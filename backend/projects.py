"""Named Projects (Säule 1), auto-resume state & longitudinal club/player history."""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Optional

from .db import get_db, safe_json_dumps, safe_json_loads, utc_now_iso

VALID_KINDS = ("opponent", "training", "team_weakness", "goalkeeper", "showcase", "instagram", "custom")
VALID_STATUSES = ("open", "in_progress", "ready", "done")


def _hydrate_project_row(conn: Any, row: Any) -> dict[str, Any]:
    d = dict(row)
    pid = int(d["id"])
    d["ui_state"] = safe_json_loads(d.pop("ui_state_json", "{}"), {})

    vrows = conn.execute(
        """
        SELECT v.id, v.title, v.duration, v.match_date, v.opponent, v.opponent_club,
               v.opponent_team_level, v.home_club, v.home_team_level, v.is_neutral_scouting,
               v.team_id, v.analysis_status, v.analysis_progress_sec, v.analysis_scope
        FROM project_videos pv
        JOIN videos v ON v.id = pv.video_id
        WHERE pv.project_id = ?
        ORDER BY pv.sort_order ASC, v.match_date DESC, v.id DESC
        """,
        (pid,),
    ).fetchall()
    vids = [dict(v) for v in vrows]
    for vv in vids:
        vv["is_neutral_scouting"] = bool(int(vv.get("is_neutral_scouting") or 0))
    vid_ids = [int(v["id"]) for v in vids]

    clip_count = int(
        conn.execute("SELECT COUNT(*) FROM project_clips WHERE project_id = ?", (pid,)).fetchone()[0] or 0
    )
    indexed_count = sum(1 for v in vids if v.get("analysis_status") == "indexed")

    open_unknowns = 0
    if vid_ids:
        placeholders = ",".join("?" for _ in vid_ids)
        open_unknowns = int(
            conn.execute(
                f"SELECT COUNT(*) FROM unknown_player_candidates WHERE status = 'pending' AND video_id IN ({placeholders})",
                tuple(vid_ids),
            ).fetchone()[0]
            or 0
        )

    last_video_title = ""
    if d.get("last_video_id"):
        lv = next((v for v in vids if int(v["id"]) == int(d["last_video_id"])), None)
        if lv:
            last_video_title = str(lv.get("title") or "")
        else:
            lrow = conn.execute("SELECT title FROM videos WHERE id = ?", (int(d["last_video_id"]),)).fetchone()
            if lrow:
                last_video_title = str(lrow["title"] or "")

    team_name = ""
    team_club = ""
    if d.get("team_id"):
        trow = conn.execute("SELECT name, club FROM teams WHERE id = ?", (int(d["team_id"]),)).fetchone()
        if trow:
            team_name = str(trow["name"] or "")
            team_club = str(trow["club"] or "")

    d["home_club"] = str(d.get("home_club") or "")
    d["home_team_level"] = str(d.get("home_team_level") or "")
    d["is_neutral_scouting"] = bool(int(d.get("is_neutral_scouting") or 0))
    d["team_name"] = team_name
    d["team_club"] = team_club
    d["video_ids"] = vid_ids
    d["videos"] = vids
    d["video_count"] = len(vids)
    d["indexed_video_count"] = indexed_count
    d["clip_count"] = clip_count
    d["open_unknowns"] = open_unknowns
    d["last_video_title"] = last_video_title
    return d


def list_projects(include_done: bool = True) -> list[dict[str, Any]]:
    with get_db() as conn:
        if include_done:
            rows = conn.execute(
                "SELECT * FROM projects ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'open' THEN 1 WHEN 'ready' THEN 2 ELSE 3 END, updated_at DESC, id DESC"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM projects WHERE status != 'done' ORDER BY updated_at DESC, id DESC"
            ).fetchall()
        return [_hydrate_project_row(conn, r) for r in rows]


def get_project(project_id: int) -> Optional[dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (int(project_id),)).fetchone()
        if not row:
            return None
        out = _hydrate_project_row(conn, row)
        crows = conn.execute(
            "SELECT clip_id FROM project_clips WHERE project_id = ? ORDER BY sort_order ASC, added_at ASC",
            (int(project_id),),
        ).fetchall()
        out["clip_ids"] = [int(r["clip_id"]) for r in crows]
        return out


def create_project(payload: dict[str, Any]) -> dict[str, Any]:
    name = str(payload.get("name") or "").strip()[:120]
    if not name:
        raise ValueError("Bitte gib einen Projektnamen ein.")
    kind = str(payload.get("kind") or "custom").strip().lower()
    if kind not in VALID_KINDS:
        kind = "custom"
    status = str(payload.get("status") or "open").strip().lower()
    if status not in VALID_STATUSES:
        status = "open"

    team_id = int(payload["team_id"]) if payload.get("team_id") not in (None, "", 0, "0") else None
    focus_player_id = int(payload["focus_player_id"]) if payload.get("focus_player_id") not in (None, "", 0, "0") else None
    mode = str(payload.get("mode") or ("goalkeeper" if kind == "goalkeeper" else ("instagram" if kind == "instagram" else ("coach_topic" if kind in ("opponent", "training", "team_weakness") else "full")))).strip()
    topic = str(payload.get("topic") or ("gegner" if kind == "opponent" else ("abwehr" if kind == "team_weakness" else "spielzuege"))).strip()
    opp_club = str(payload.get("opponent_club") or "").strip()[:120]
    opp_level = str(payload.get("opponent_team_level") or "").strip()[:80]
    home_club = str(payload.get("home_club") or "").strip()[:120]
    home_level = str(payload.get("home_team_level") or "").strip()[:80]
    is_neutral = 1 if payload.get("is_neutral_scouting") else 0
    note = str(payload.get("next_step_note") or "").strip()[:400]
    raw_vids = payload.get("video_ids") or []
    vid_ids: list[int] = []
    for v in raw_vids if isinstance(raw_vids, list) else []:
        try:
            vi = int(v)
            if vi > 0 and vi not in vid_ids:
                vid_ids.append(vi)
        except (TypeError, ValueError):
            pass

    last_video_id = int(payload["last_video_id"]) if payload.get("last_video_id") not in (None, "", 0, "0") else (vid_ids[0] if vid_ids else None)
    last_ts = max(0.0, float(payload.get("last_timestamp") or 0.0))
    now = utc_now_iso()

    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO projects
                (name, kind, status, team_id, opponent_club, opponent_team_level,
                 home_club, home_team_level, is_neutral_scouting,
                 focus_player_id, mode, topic, last_video_id, last_timestamp,
                 next_step_note, ui_state_json, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                name,
                kind,
                status,
                team_id,
                opp_club,
                opp_level,
                home_club,
                home_level,
                is_neutral,
                focus_player_id,
                mode,
                topic,
                last_video_id,
                round(last_ts, 2),
                note,
                safe_json_dumps(payload.get("ui_state") or {}),
                now,
                now,
            ),
        )
        pid = int(cur.lastrowid)
        for idx, vid in enumerate(vid_ids):
            conn.execute(
                "INSERT OR IGNORE INTO project_videos (project_id, video_id, sort_order, added_at) VALUES (?, ?, ?, ?)",
                (pid, vid, idx, now),
            )
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
        out = _hydrate_project_row(conn, row)
        out["clip_ids"] = []
        return out


def update_project(project_id: int, payload: dict[str, Any]) -> Optional[dict[str, Any]]:
    pid = int(project_id)
    now = utc_now_iso()
    with get_db() as conn:
        existing = conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
        if not existing:
            return None
        name = str(payload.get("name", existing["name"])).strip()[:120] or str(existing["name"])
        kind = str(payload.get("kind", existing["kind"])).strip().lower()
        if kind not in VALID_KINDS:
            kind = str(existing["kind"])
        status = str(payload.get("status", existing["status"])).strip().lower()
        if status not in VALID_STATUSES:
            status = str(existing["status"])

        team_id = existing["team_id"]
        if "team_id" in payload:
            team_id = int(payload["team_id"]) if payload["team_id"] not in (None, "", 0, "0") else None

        focus_player_id = existing["focus_player_id"]
        if "focus_player_id" in payload:
            focus_player_id = int(payload["focus_player_id"]) if payload["focus_player_id"] not in (None, "", 0, "0") else None

        last_video_id = existing["last_video_id"]
        if "last_video_id" in payload:
            last_video_id = int(payload["last_video_id"]) if payload["last_video_id"] not in (None, "", 0, "0") else None

        last_ts = max(0.0, float(payload.get("last_timestamp", existing["last_timestamp"] or 0.0)))
        opp_club = str(payload.get("opponent_club", existing["opponent_club"] or "")).strip()[:120]
        opp_level = str(payload.get("opponent_team_level", existing["opponent_team_level"] or "")).strip()[:80]
        home_club = str(payload.get("home_club", existing["home_club"] if "home_club" in existing.keys() else "") or "").strip()[:120]
        home_level = str(payload.get("home_team_level", existing["home_team_level"] if "home_team_level" in existing.keys() else "") or "").strip()[:80]
        is_neutral = (
            1 if payload.get("is_neutral_scouting") else 0
        ) if "is_neutral_scouting" in payload else int(existing["is_neutral_scouting"] if "is_neutral_scouting" in existing.keys() else 0)
        mode = str(payload.get("mode", existing["mode"] or "full")).strip()
        topic = str(payload.get("topic", existing["topic"] or "spielzuege")).strip()
        note = str(payload.get("next_step_note", existing["next_step_note"] or "")).strip()[:400]
        ui_state_json = (
            safe_json_dumps(payload["ui_state"]) if "ui_state" in payload else str(existing["ui_state_json"] or "{}")
        )

        conn.execute(
            """
            UPDATE projects
            SET name = ?, kind = ?, status = ?, team_id = ?, opponent_club = ?, opponent_team_level = ?,
                home_club = ?, home_team_level = ?, is_neutral_scouting = ?,
                focus_player_id = ?, mode = ?, topic = ?, last_video_id = ?, last_timestamp = ?,
                next_step_note = ?, ui_state_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                name,
                kind,
                status,
                team_id,
                opp_club,
                opp_level,
                home_club,
                home_level,
                is_neutral,
                focus_player_id,
                mode,
                topic,
                last_video_id,
                round(last_ts, 2),
                note,
                ui_state_json,
                now,
                pid,
            ),
        )

        if "video_ids" in payload and isinstance(payload["video_ids"], list):
            conn.execute("DELETE FROM project_videos WHERE project_id = ?", (pid,))
            for idx, v in enumerate(payload["video_ids"]):
                try:
                    vi = int(v)
                except (TypeError, ValueError):
                    continue
                if vi > 0:
                    conn.execute(
                        "INSERT OR IGNORE INTO project_videos (project_id, video_id, sort_order, added_at) VALUES (?, ?, ?, ?)",
                        (pid, vi, idx, now),
                    )
        elif last_video_id is not None:
            conn.execute(
                "INSERT OR IGNORE INTO project_videos (project_id, video_id, sort_order, added_at) VALUES (?, ?, 99, ?)",
                (pid, last_video_id, now),
            )

        row = conn.execute("SELECT * FROM projects WHERE id = ?", (pid,)).fetchone()
        out = _hydrate_project_row(conn, row)
        crows = conn.execute("SELECT clip_id FROM project_clips WHERE project_id = ? ORDER BY sort_order ASC", (pid,)).fetchall()
        out["clip_ids"] = [int(r["clip_id"]) for r in crows]
        return out


def delete_project(project_id: int) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM projects WHERE id = ?", (int(project_id),))
        return int(cur.rowcount or 0) > 0


def attach_clip_to_project(project_id: int, clip_id: int) -> bool:
    now = utc_now_iso()
    with get_db() as conn:
        p = conn.execute("SELECT id FROM projects WHERE id = ?", (int(project_id),)).fetchone()
        c = conn.execute("SELECT id FROM clips WHERE id = ?", (int(clip_id),)).fetchone()
        if not p or not c:
            return False
        max_ord = int(
            conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM project_clips WHERE project_id = ?", (int(project_id),)).fetchone()[0] or 0
        )
        conn.execute(
            "INSERT OR IGNORE INTO project_clips (project_id, clip_id, sort_order, added_at) VALUES (?, ?, ?, ?)",
            (int(project_id), int(clip_id), max_ord + 1, now),
        )
        conn.execute("UPDATE projects SET updated_at = ? WHERE id = ?", (now, int(project_id)))
        return True


def detach_clip_from_project(project_id: int, clip_id: int) -> bool:
    with get_db() as conn:
        cur = conn.execute(
            "DELETE FROM project_clips WHERE project_id = ? AND clip_id = ?",
            (int(project_id), int(clip_id)),
        )
        return int(cur.rowcount or 0) > 0


def get_club_history(club_query: str = "") -> list[dict[str, Any]]:
    """Aggregate matches, projects & age-group levels per club for longitudinal scouting."""
    q = str(club_query or "").strip().lower()
    with get_db() as conn:
        vrows = conn.execute(
            """
            SELECT id, title, opponent, opponent_club, opponent_team_level,
                   home_club, home_team_level, is_neutral_scouting, match_date, season_label,
                   analysis_status, duration
            FROM videos
            WHERE TRIM(COALESCE(opponent_club, '')) != ''
               OR TRIM(COALESCE(opponent, '')) != ''
               OR TRIM(COALESCE(home_club, '')) != ''
            ORDER BY match_date DESC, id DESC
            """
        ).fetchall()
        prows = conn.execute(
            "SELECT id, name, kind, status, opponent_club, opponent_team_level, home_club, home_team_level, updated_at FROM projects WHERE TRIM(COALESCE(opponent_club, '')) != '' OR TRIM(COALESCE(home_club, '')) != ''"
        ).fetchall()

    clubs: dict[str, dict[str, Any]] = {}
    seen_club_video: set[tuple[str, int]] = set()

    def _add_video_club(vr: Any, club_raw: str, level_raw: str, role: str) -> None:
        club = str(club_raw or "").strip()
        if not club:
            return
        if q and q not in club.lower():
            return
        key = club.lower()
        vid_id = int(vr["id"])
        if (key, vid_id) in seen_club_video:
            return
        seen_club_video.add((key, vid_id))
        lvl = str(level_raw or "Unbekannt").strip() or "Unbekannt"
        bucket = clubs.setdefault(key, {"club": club, "levels": defaultdict(list), "projects": [], "total_videos": 0})
        bucket["levels"][lvl].append({
            "video_id": vid_id,
            "title": vr["title"],
            "match_date": vr["match_date"] or "",
            "season_label": vr["season_label"] or "",
            "analysis_status": vr["analysis_status"] or "none",
            "duration": float(vr["duration"] or 0.0),
            "role": role,
        })
        bucket["total_videos"] += 1

    for vr in vrows:
        _add_video_club(vr, vr["opponent_club"] or vr["opponent"] or "", vr["opponent_team_level"] or "", "opponent")
        if vr["home_club"]:
            _add_video_club(vr, vr["home_club"], vr["home_team_level"] or "", "home")

    seen_club_proj: set[tuple[str, int]] = set()
    for pr in prows:
        for club_raw, lvl_raw in (
            (pr["opponent_club"] or "", pr["opponent_team_level"] or ""),
            (pr["home_club"] or "", pr["home_team_level"] or ""),
        ):
            club = str(club_raw).strip()
            if not club:
                continue
            if q and q not in club.lower():
                continue
            key = club.lower()
            pid = int(pr["id"])
            if (key, pid) in seen_club_proj:
                continue
            seen_club_proj.add((key, pid))
            bucket = clubs.setdefault(key, {"club": club, "levels": defaultdict(list), "projects": [], "total_videos": 0})
            bucket["projects"].append({
                "project_id": pid,
                "name": pr["name"],
                "kind": pr["kind"],
                "status": pr["status"],
                "opponent_team_level": lvl_raw,
                "updated_at": pr["updated_at"],
            })

    out: list[dict[str, Any]] = []
    for data in clubs.values():
        out.append({
            "club": data["club"],
            "total_videos": data["total_videos"],
            "levels": [
                {"level": lvl, "matches": matches}
                for lvl, matches in sorted(data["levels"].items(), key=lambda x: x[0])
            ],
            "projects": data["projects"],
        })
    out.sort(key=lambda x: (-x["total_videos"], x["club"].lower()))
    return out


def get_player_history(player_id: int) -> Optional[dict[str, Any]]:
    """Longitudinal player history across teams, age groups (e.g. C-Jugend -> B-Jugend) and seasons."""
    pid = int(player_id)
    with get_db() as conn:
        prow = conn.execute("SELECT id, name, jersey_number, position, handedness FROM players WHERE id = ?", (pid,)).fetchone()
        if not prow:
            return None
        mrows = conn.execute(
            """
            SELECT ptm.team_id, ptm.jersey_number, ptm.position, ptm.role_label,
                   ptm.age_group, ptm.season_label, ptm.created_at,
                   t.name AS team_name, t.club
            FROM player_team_memberships ptm
            JOIN teams t ON t.id = ptm.team_id
            WHERE ptm.player_id = ?
            ORDER BY ptm.season_label DESC, ptm.created_at DESC
            """,
            (pid,),
        ).fetchall()
        crows = conn.execute(
            """
            SELECT c.video_id, v.title, v.match_date, v.opponent, v.opponent_club,
                   v.opponent_team_level, v.season_label, c.tags_json
            FROM clips c
            JOIN videos v ON v.id = c.video_id
            WHERE c.player_id = ?
            ORDER BY v.match_date DESC, c.start_time ASC
            """,
            (pid,),
        ).fetchall()

    by_video: dict[int, dict[str, Any]] = {}
    for cr in crows:
        vid = int(cr["video_id"])
        entry = by_video.setdefault(vid, {
            "video_id": vid,
            "title": cr["title"],
            "match_date": cr["match_date"] or "",
            "opponent": cr["opponent_club"] or cr["opponent"] or "",
            "opponent_team_level": cr["opponent_team_level"] or "",
            "season_label": cr["season_label"] or "",
            "clips": 0,
            "goals": 0,
        })
        entry["clips"] += 1
        tags = safe_json_loads(cr["tags_json"], [])
        if isinstance(tags, list) and any(str(t).lower() in ("tor", "traumtor", "siebenmeter") for t in tags):
            entry["goals"] += 1

    return {
        "player": dict(prow),
        "memberships": [dict(m) for m in mrows],
        "matches": list(by_video.values()),
        "total_clips": sum(x["clips"] for x in by_video.values()),
        "total_goals": sum(x["goals"] for x in by_video.values()),
    }
