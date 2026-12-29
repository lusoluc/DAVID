"""Season-wide statistics, cross-team player profile, on/off-court impact, auto insights & CSV export for DAVID 1.0."""

from __future__ import annotations

import csv
import io
from collections import Counter, defaultdict
from typing import Any, Optional

from .db import get_db, safe_json_loads
from .i18n import normalize_lang, t as i18n_t, translate_position, translate_tag

OPPONENT_TAGS = {
    "gegner_spielzug",
    "schluesselspieler",
    "wurftendenz",
    "abwehr_schwaeche",
    "tw_schwaeche",
    "rueckzug_schwaeche",
    "sieben_gegen_sechs",
}

FOUL_TAGS = {
    "foul",
    "zwei_minuten",
    "siebenmeter",
}

TAG_LABELS = {
    "gegner_spielzug": "Gegner-Spielzug",
    "schluesselspieler": "Schlüsselspieler",
    "wurftendenz": "Wurftendenz",
    "abwehr_schwaeche": "Abwehr-Schwäche",
    "tw_schwaeche": "TW-Schwäche",
    "rueckzug_schwaeche": "Rückzug-Schwäche",
    "sieben_gegen_sechs": "7 gegen 6",
}

ACTIVITY_WINDOW_SECONDS = 90.0


def _table_exists(conn: Any, table_name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
        (table_name,),
    ).fetchone()
    return row is not None


def _pct(num: int | float, den: int | float) -> Optional[float]:
    if not den or den <= 0:
        return None
    return round((float(num) / float(den)) * 100.0, 1)


def _rate_per_10(count: int | float, total_clips: int) -> Optional[float]:
    if total_clips <= 0:
        return None
    return round((float(count) / float(total_clips)) * 10.0, 2)


def _rate_per_10min(count: int | float, minutes: Optional[float]) -> Optional[float]:
    if minutes is None or minutes <= 0:
        return None
    return round((float(count) / float(minutes)) * 10.0, 2)


def _fmt_de(val: Optional[float], decimals: int = 1) -> str:
    if val is None:
        return "–"
    return f"{float(val):.{decimals}f}".replace(".", ",")


def _quality_score(rating_counts: dict[str, int]) -> Optional[float]:
    good = int(rating_counts.get("good", 0))
    neutral = int(rating_counts.get("neutral", 0))
    improve = int(rating_counts.get("improve", 0))
    total = good + neutral + improve
    if total <= 0:
        return None
    return round(((good * 100.0) + (neutral * 50.0)) / total, 1)


def _empty_counters() -> dict[str, Any]:
    return {
        "clips": 0,
        "goals": 0,
        "misses": 0,
        "saves": 0,
        "goals_against": 0,
        "assists": 0,
        "tech_errors": 0,
        "fouls": 0,
        "steals": 0,
        "fastbreaks": 0,
        "rating_counts": {"good": 0, "neutral": 0, "improve": 0},
        "opponent_tags": Counter(),
    }


def _accumulate_clip(bucket: dict[str, Any], clip: dict[str, Any]) -> None:
    tags = [str(t).strip().lower() for t in (clip.get("tags") or []) if t]
    tag_set = set(tags)
    rating = str(clip.get("rating") or "neutral").strip().lower()
    if rating not in ("good", "neutral", "improve"):
        rating = "neutral"

    bucket["clips"] += 1
    bucket["rating_counts"][rating] += 1

    if "tor" in tag_set:
        bucket["goals"] += 1
    if "fehlwurf" in tag_set:
        bucket["misses"] += 1
    if "parade" in tag_set:
        bucket["saves"] += 1
    if "gegentor" in tag_set:
        bucket["goals_against"] += 1
    if "assist" in tag_set:
        bucket["assists"] += 1
    if "tech_fehler" in tag_set:
        bucket["tech_errors"] += 1
    if tag_set & FOUL_TAGS:
        bucket["fouls"] += 1
    if "ballgewinn" in tag_set:
        bucket["steals"] += 1
    if "gegenstoss" in tag_set or "gegenstoss_einleitung" in tag_set:
        bucket["fastbreaks"] += 1

    for t in tag_set:
        if t in OPPONENT_TAGS:
            bucket["opponent_tags"][t] += 1


def _finalize_counters(bucket: dict[str, Any], games_count: int = 1) -> dict[str, Any]:
    goals = int(bucket["goals"])
    misses = int(bucket["misses"])
    shots = goals + misses
    saves = int(bucket["saves"])
    goals_against = int(bucket["goals_against"])
    gk_shots = saves + goals_against
    rc = dict(bucket["rating_counts"])
    total_rated = rc["good"] + rc["neutral"] + rc["improve"]
    g = max(1, int(games_count)) if games_count else 0

    return {
        "clips": int(bucket["clips"]),
        "goals": goals,
        "misses": misses,
        "shots": shots,
        "shot_pct": _pct(goals, shots),
        "saves": saves,
        "goals_against": goals_against,
        "gk_shots": gk_shots,
        "save_pct": _pct(saves, gk_shots),
        "assists": int(bucket["assists"]),
        "tech_errors": int(bucket["tech_errors"]),
        "fouls": int(bucket["fouls"]),
        "steals": int(bucket["steals"]),
        "fastbreaks": int(bucket["fastbreaks"]),
        "rating_counts": rc,
        "good_pct": _pct(rc["good"], total_rated),
        "improve_pct": _pct(rc["improve"], total_rated),
        "quality_score": _quality_score(rc),
        "goals_per_game": round(goals / g, 2) if g else 0.0,
        "tech_errors_per_game": round(int(bucket["tech_errors"]) / g, 2) if g else 0.0,
        "fouls_per_game": round(int(bucket["fouls"]) / g, 2) if g else 0.0,
        "steals_per_game": round(int(bucket["steals"]) / g, 2) if g else 0.0,
    }


def _make_trend_entry(
    label: str,
    early: Optional[float],
    late: Optional[float],
    unit: str = "",
    higher_is_better: bool = True,
    epsilon: float = 0.05,
) -> dict[str, Any]:
    if early is None or late is None:
        return {
            "label": label,
            "early": round(early, 1) if early is not None else None,
            "late": round(late, 1) if late is not None else None,
            "delta": None,
            "unit": unit,
            "direction": "flat",
            "is_improvement": None,
        }
    delta = round(float(late) - float(early), 1)
    if abs(delta) <= epsilon:
        direction = "flat"
        is_improvement = None
    elif delta > 0:
        direction = "up"
        is_improvement = bool(higher_is_better)
    else:
        direction = "down"
        is_improvement = not bool(higher_is_better)
    return {
        "label": label,
        "early": round(float(early), 1),
        "late": round(float(late), 1),
        "delta": delta,
        "unit": unit,
        "direction": direction,
        "is_improvement": is_improvement,
    }


def _aggregate_half(items: list[dict[str, Any]]) -> dict[str, Any]:
    bucket = _empty_counters()
    for it in items:
        bucket["clips"] += int(it.get("clips", 0))
        bucket["goals"] += int(it.get("goals", 0))
        bucket["misses"] += int(it.get("misses", 0))
        bucket["saves"] += int(it.get("saves", 0))
        bucket["goals_against"] += int(it.get("goals_against", 0))
        bucket["assists"] += int(it.get("assists", 0))
        bucket["tech_errors"] += int(it.get("tech_errors", 0))
        bucket["fouls"] += int(it.get("fouls", 0))
        bucket["steals"] += int(it.get("steals", 0))
        bucket["fastbreaks"] += int(it.get("fastbreaks", 0))
        rc = it.get("rating_counts") or {}
        bucket["rating_counts"]["good"] += int(rc.get("good", 0))
        bucket["rating_counts"]["neutral"] += int(rc.get("neutral", 0))
        bucket["rating_counts"]["improve"] += int(rc.get("improve", 0))
    return _finalize_counters(bucket, games_count=len(items))


def _compute_trends(game_items: list[dict[str, Any]], include_team_only: bool = True) -> dict[str, Any]:
    n = len(game_items)
    if n < 2:
        mode = "insufficient"
        early_items: list[dict[str, Any]] = []
        late_items: list[dict[str, Any]] = []
        early_label = "Keine Vergleichsbasis"
        late_label = "Mind. 2 Spiele nötig"
        e_fin = {
            k: None
            for k in (
                "shot_pct",
                "save_pct",
                "quality_score",
                "tech_errors_per_game",
                "goals_per_game",
                "good_pct",
                "steals_per_game",
            )
        }
        l_fin = dict(e_fin)
    else:
        if n == 2:
            mode = "first_vs_last"
            early_items = [game_items[0]]
            late_items = [game_items[1]]
            early_label = "1. Spiel"
            late_label = "2. Spiel"
        else:
            mode = "halves"
            split = n // 2
            early_items = game_items[:split]
            late_items = game_items[split:]
            early_label = f"Frühere Spiele ({len(early_items)})"
            late_label = f"Neuere Spiele ({len(late_items)})"
        e_fin = _aggregate_half(early_items)
        l_fin = _aggregate_half(late_items)

    metrics = {
        "shot_pct": _make_trend_entry("Wurfquote", e_fin["shot_pct"], l_fin["shot_pct"], "%", higher_is_better=True),
        "save_pct": _make_trend_entry("Fangquote", e_fin["save_pct"], l_fin["save_pct"], "%", higher_is_better=True),
        "quality_score": _make_trend_entry("Qualitäts-Score", e_fin["quality_score"], l_fin["quality_score"], "Pkt.", higher_is_better=True),
        "tech_errors_per_game": _make_trend_entry("Tech. Fehler / Spiel", e_fin["tech_errors_per_game"], l_fin["tech_errors_per_game"], "", higher_is_better=False),
        "goals_per_game": _make_trend_entry("Tore / Spiel", e_fin["goals_per_game"], l_fin["goals_per_game"], "", higher_is_better=True),
        "good_pct": _make_trend_entry("Stark-Quote", e_fin["good_pct"], l_fin["good_pct"], "%", higher_is_better=True),
    }
    if include_team_only:
        metrics["steals_per_game"] = _make_trend_entry(
            "Ballgewinne / Spiel", e_fin["steals_per_game"], l_fin["steals_per_game"], "", higher_is_better=True
        )

    return {
        "comparison_mode": mode,
        "early_games": len(early_items),
        "late_games": len(late_items),
        "early_label": early_label,
        "late_label": late_label,
        "metrics": metrics,
    }


def _video_sort_key(video: dict[str, Any]) -> tuple[int, str, str, int]:
    match_date = str(video.get("match_date") or "").strip()
    created_at = str(video.get("created_at") or "").strip()
    if match_date:
        return (0, match_date, created_at, int(video["id"]))
    return (1, created_at[:10] if created_at else "9999-99-99", created_at, int(video["id"]))


def _merge_intervals(intervals: list[tuple[float, float]]) -> list[tuple[float, float]]:
    if not intervals:
        return []
    cleaned = sorted((max(0.0, float(s)), max(0.0, float(e))) for s, e in intervals if float(e) >= float(s))
    if not cleaned:
        return []
    merged: list[tuple[float, float]] = [cleaned[0]]
    for s, e in cleaned[1:]:
        ps, pe = merged[-1]
        if s <= pe + 0.01:
            merged[-1] = (ps, max(pe, e))
        else:
            merged.append((s, e))
    return merged


def _in_intervals(ts: float, intervals: list[tuple[float, float]]) -> bool:
    for s, e in intervals:
        if s - 0.01 <= ts <= e + 0.01:
            return True
    return False


def _intervals_duration(intervals: list[tuple[float, float]]) -> float:
    return sum(max(0.0, e - s) for s, e in intervals)


def _empty_season_response(
    team_id: Optional[int],
    cross_team_player_id: Optional[int] = None,
    cross_team_profile: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    empty_zones = {
        str(z): {
            "zone": z,
            "saves": 0,
            "goals_against": 0,
            "goals": 0,
            "misses": 0,
            "total": 0,
            "save_pct": None,
        }
        for z in range(1, 10)
    }
    return {
        "video_count": 0,
        "video_ids": [],
        "team_id": team_id,
        "cross_team_player_id": cross_team_player_id,
        "date_range": {"from": "", "to": ""},
        "summary": {
            "games": 0,
            "clips": 0,
            "goals": 0,
            "misses": 0,
            "shots": 0,
            "shot_pct": None,
            "saves": 0,
            "goals_against": 0,
            "gk_shots": 0,
            "save_pct": None,
            "assists": 0,
            "tech_errors": 0,
            "fouls": 0,
            "steals": 0,
            "fastbreaks": 0,
            "rating_counts": {"good": 0, "neutral": 0, "improve": 0},
            "good_pct": None,
            "improve_pct": None,
            "quality_score": None,
        },
        "trends": _compute_trends([]),
        "games": [],
        "players": [],
        "plays": [],
        "shot_zones": empty_zones,
        "opponent_tags": [],
        "opponents": [],
        "cross_team_profile": cross_team_profile,
        "on_off_impact": [],
        "auto_insights": [],
    }


def _find_player_video_ids(conn: Any, player_id: int) -> list[int]:
    """Find all video IDs across all teams associated with a player."""
    vids: set[int] = set()
    for r in conn.execute("SELECT DISTINCT video_id FROM clips WHERE player_id = ?", (player_id,)).fetchall():
        vids.add(int(r["video_id"]))
    if _table_exists(conn, "video_lineup"):
        for r in conn.execute("SELECT DISTINCT video_id FROM video_lineup WHERE player_id = ?", (player_id,)).fetchall():
            vids.add(int(r["video_id"]))
    if _table_exists(conn, "player_stints"):
        for r in conn.execute("SELECT DISTINCT video_id FROM player_stints WHERE player_id = ?", (player_id,)).fetchall():
            vids.add(int(r["video_id"]))
    team_ids: set[int] = set()
    prow = conn.execute("SELECT team_id FROM players WHERE id = ?", (player_id,)).fetchone()
    if prow and prow["team_id"] is not None:
        team_ids.add(int(prow["team_id"]))
    if _table_exists(conn, "player_team_memberships"):
        for r in conn.execute("SELECT team_id FROM player_team_memberships WHERE player_id = ?", (player_id,)).fetchall():
            if r["team_id"] is not None:
                team_ids.add(int(r["team_id"]))
    if team_ids:
        ph = ",".join("?" for _ in team_ids)
        for r in conn.execute(f"SELECT id FROM videos WHERE team_id IN ({ph})", list(team_ids)).fetchall():
            vids.add(int(r["id"]))
    return sorted(vids)


def _resolve_jersey_number(
    player_id: int,
    video_id: Optional[int],
    team_id: Optional[int],
    lineup_map: dict[tuple[int, int], int],
    membership_map: dict[tuple[int, int], int],
    player_default_map: dict[int, int],
) -> int:
    if video_id is not None and (video_id, player_id) in lineup_map:
        return int(lineup_map[(video_id, player_id)])
    if team_id is not None and (player_id, team_id) in membership_map:
        return int(membership_map[(player_id, team_id)])
    return int(player_default_map.get(player_id, 0))


def _finalize_onoff_bucket(bucket: dict[str, Any], minutes: Optional[float]) -> dict[str, Any]:
    fin = _finalize_counters(bucket, games_count=1)
    n = int(fin["clips"])
    return {
        "clips": n,
        "tech_errors": fin["tech_errors"],
        "tech_errors_rate": _rate_per_10(fin["tech_errors"], n),
        "tech_errors_per_10min": _rate_per_10min(fin["tech_errors"], minutes),
        "fouls": fin["fouls"],
        "fouls_rate": _rate_per_10(fin["fouls"], n),
        "fouls_per_10min": _rate_per_10min(fin["fouls"], minutes),
        "goals": fin["goals"],
        "goals_rate": _rate_per_10(fin["goals"], n),
        "goals_per_10min": _rate_per_10min(fin["goals"], minutes),
        "misses": fin["misses"],
        "shots": fin["shots"],
        "shot_pct": fin["shot_pct"],
        "goals_against": fin["goals_against"],
        "goals_against_rate": _rate_per_10(fin["goals_against"], n),
        "goals_against_per_10min": _rate_per_10min(fin["goals_against"], minutes),
        "steals": fin["steals"],
        "steals_rate": _rate_per_10(fin["steals"], n),
        "steals_per_10min": _rate_per_10min(fin["steals"], minutes),
        "good_pct": fin["good_pct"],
        "quality_score": fin["quality_score"],
    }


def _make_onoff_delta(
    with_val: Optional[float],
    without_val: Optional[float],
    higher_is_better: bool,
    epsilon: float = 0.05,
) -> dict[str, Any]:
    if with_val is None or without_val is None:
        return {
            "with_val": with_val,
            "without_val": without_val,
            "delta": None,
            "pct_change": None,
            "is_improvement": None,
        }
    delta = round(float(with_val) - float(without_val), 2)
    pct_change: Optional[float] = None
    if abs(float(without_val)) > 1e-6:
        pct_change = round(((float(with_val) - float(without_val)) / abs(float(without_val))) * 100.0, 1)
    if abs(delta) <= epsilon:
        is_improvement = None
    elif delta > 0:
        is_improvement = bool(higher_is_better)
    else:
        is_improvement = not bool(higher_is_better)
    return {
        "with_val": round(float(with_val), 2),
        "without_val": round(float(without_val), 2),
        "delta": delta,
        "pct_change": pct_change,
        "is_improvement": is_improvement,
    }


def _build_on_off_impact(
    videos: list[dict[str, Any]],
    all_clips_by_video: dict[int, list[dict[str, Any]]],
    stints_by_video_player: dict[int, dict[int, list[tuple[float, Optional[float]]]]],
    lineup_played_players: dict[int, set[int]],
    player_info: dict[int, dict[str, Any]],
    priority_player_id: Optional[int] = None,
) -> list[dict[str, Any]]:
    # Collect every active player across selected videos
    active_pids: set[int] = set()
    player_clip_times: dict[int, dict[int, list[tuple[float, float]]]] = defaultdict(lambda: defaultdict(list))
    for v in videos:
        vid = int(v["id"])
        active_pids.update(lineup_played_players.get(vid, set()))
        for pid in stints_by_video_player.get(vid, {}).keys():
            active_pids.add(int(pid))
        for c in all_clips_by_video.get(vid, []):
            cpid = c.get("player_id")
            if cpid is not None:
                cpid_int = int(cpid)
                active_pids.add(cpid_int)
                s = float(c.get("start_time") or 0.0)
                e = max(s, float(c.get("end_time") or s))
                player_clip_times[cpid_int][vid].append((s, e))

    if not active_pids:
        return []

    results: list[dict[str, Any]] = []
    for pid in active_pids:
        meta = player_info.get(pid)
        if not meta:
            continue

        # Determine if player has any recorded stints in selected videos
        has_stints = any(
            bool(stints_by_video_player.get(int(v["id"]), {}).get(pid))
            for v in videos
        )

        with_bucket = _empty_counters()
        without_bucket = _empty_counters()
        with_seconds = 0.0
        without_seconds = 0.0
        basis_games = 0

        if has_stints:
            basis = "stints"
            basis_label = "Exakte Einsatzzeiten (Stints)"
            basis_note = "Berechnet anhand der erfassten Ein-/Auswechslungen in den gewählten Spielen."
            for v in videos:
                vid = int(v["id"])
                vclips = all_clips_by_video.get(vid, [])
                raw_stints = stints_by_video_player.get(vid, {}).get(pid, [])
                # Determine fallback video end time for open stints or video duration
                max_clip_end = max((float(c.get("end_time") or 0.0) for c in vclips), default=0.0)
                v_dur = max(float(v.get("duration") or 0.0), max_clip_end)

                resolved_intervals: list[tuple[float, float]] = []
                for s, e in raw_stints:
                    end_val = float(e) if e is not None else max(float(s), v_dur)
                    if v_dur > 0:
                        end_val = min(end_val, max(v_dur, float(s)))
                    resolved_intervals.append((max(0.0, float(s)), max(float(s), end_val)))
                merged = _merge_intervals(resolved_intervals)

                if raw_stints:
                    basis_games += 1
                    stint_dur = _intervals_duration(merged)
                    with_seconds += stint_dur
                    if v_dur > 0:
                        without_seconds += max(0.0, v_dur - stint_dur)
                elif v_dur > 0:
                    without_seconds += v_dur

                for c in vclips:
                    s = float(c.get("start_time") or 0.0)
                    e = max(s, float(c.get("end_time") or s))
                    mid = (s + e) / 2.0
                    if merged and _in_intervals(mid, merged):
                        _accumulate_clip(with_bucket, c)
                    else:
                        _accumulate_clip(without_bucket, c)
            with_minutes: Optional[float] = round(with_seconds / 60.0, 1) if with_seconds > 0 else 0.0
            without_minutes: Optional[float] = round(without_seconds / 60.0, 1) if without_seconds > 0 else 0.0
        else:
            basis = "clips_heuristic"
            basis_label = "Szenen-Heuristik (±90s)"
            basis_note = (
                "Keine Einsatzzeiten erfasst – Aktivitätsfenster (±90s um Szenen mit Beteiligung). "
                "Tipp: Im Editor „Auf dem Feld“ markieren für exakte Werte."
            )
            with_minutes = None
            without_minutes = None
            for v in videos:
                vid = int(v["id"])
                p_times = player_clip_times.get(pid, {}).get(vid, [])
                if not p_times:
                    continue
                basis_games += 1
                windows = _merge_intervals(
                    [(max(0.0, s - ACTIVITY_WINDOW_SECONDS), e + ACTIVITY_WINDOW_SECONDS) for s, e in p_times]
                )
                for c in all_clips_by_video.get(vid, []):
                    s = float(c.get("start_time") or 0.0)
                    e = max(s, float(c.get("end_time") or s))
                    mid = (s + e) / 2.0
                    if _in_intervals(mid, windows):
                        _accumulate_clip(with_bucket, c)
                    else:
                        _accumulate_clip(without_bucket, c)

        if with_bucket["clips"] == 0 and without_bucket["clips"] == 0:
            continue

        with_m = _finalize_onoff_bucket(with_bucket, with_minutes)
        without_m = _finalize_onoff_bucket(without_bucket, without_minutes)

        deltas = {
            "tech_errors_rate": _make_onoff_delta(with_m["tech_errors_rate"], without_m["tech_errors_rate"], higher_is_better=False),
            "fouls_rate": _make_onoff_delta(with_m["fouls_rate"], without_m["fouls_rate"], higher_is_better=False),
            "shot_pct": _make_onoff_delta(with_m["shot_pct"], without_m["shot_pct"], higher_is_better=True),
            "goals_rate": _make_onoff_delta(with_m["goals_rate"], without_m["goals_rate"], higher_is_better=True),
            "goals_against_rate": _make_onoff_delta(with_m["goals_against_rate"], without_m["goals_against_rate"], higher_is_better=False),
            "steals_rate": _make_onoff_delta(with_m["steals_rate"], without_m["steals_rate"], higher_is_better=True),
            "quality_score": _make_onoff_delta(with_m["quality_score"], without_m["quality_score"], higher_is_better=True),
        }

        highlights: list[str] = []
        p_tag = f"#{meta['jersey_number']} {meta['name']}"
        te_d = deltas["tech_errors_rate"]
        if te_d["is_improvement"] is True and te_d["pct_change"] is not None:
            highlights.append(
                f"{abs(te_d['pct_change']):.0f} % weniger techn. Fehler ({_fmt_de(te_d['with_val'])} statt {_fmt_de(te_d['without_val'])} pro 10 Szenen)."
            )
        elif te_d["is_improvement"] is False and te_d["pct_change"] is not None:
            highlights.append(
                f"{abs(te_d['pct_change']):.0f} % mehr techn. Fehler ({_fmt_de(te_d['with_val'])} statt {_fmt_de(te_d['without_val'])} pro 10 Szenen)."
            )
        fl_d = deltas["fouls_rate"]
        if fl_d["is_improvement"] is True and fl_d["pct_change"] is not None:
            highlights.append(
                f"{abs(fl_d['pct_change']):.0f} % weniger Fouls/Strafen ({_fmt_de(fl_d['with_val'])} statt {_fmt_de(fl_d['without_val'])} pro 10 Szenen)."
            )
        elif fl_d["is_improvement"] is False and fl_d["pct_change"] is not None:
            highlights.append(
                f"{abs(fl_d['pct_change']):.0f} % mehr Fouls/Strafen ({_fmt_de(fl_d['with_val'])} statt {_fmt_de(fl_d['without_val'])} pro 10 Szenen)."
            )
        sh_d = deltas["shot_pct"]
        if sh_d["delta"] is not None and abs(sh_d["delta"]) >= 1.0:
            sign = "+" if sh_d["delta"] > 0 else ""
            highlights.append(f"Wurfquote {sign}{_fmt_de(sh_d['delta'])} % ({_fmt_de(sh_d['with_val'])} % vs. {_fmt_de(sh_d['without_val'])} %).")
        ga_d = deltas["goals_against_rate"]
        if ga_d["is_improvement"] is True and ga_d["pct_change"] is not None:
            highlights.append(
                f"{abs(ga_d['pct_change']):.0f} % weniger Gegentore ({_fmt_de(ga_d['with_val'])} statt {_fmt_de(ga_d['without_val'])} pro 10 Szenen)."
            )
        st_d = deltas["steals_rate"]
        if st_d["is_improvement"] is True and st_d["delta"] is not None:
            highlights.append(
                f"Mehr Ballgewinne mit {p_tag} ({_fmt_de(st_d['with_val'])} statt {_fmt_de(st_d['without_val'])} pro 10 Szenen)."
            )
        qs_d = deltas["quality_score"]
        if qs_d["delta"] is not None and abs(qs_d["delta"]) >= 3.0:
            sign = "+" if qs_d["delta"] > 0 else ""
            highlights.append(f"Qualitäts-Score {sign}{_fmt_de(qs_d['delta'])} Pkt.")

        results.append(
            {
                "player_id": pid,
                "name": meta["name"],
                "jersey_number": int(meta["jersey_number"]),
                "position": meta["position"],
                "basis": basis,
                "basis_label": basis_label,
                "basis_note": basis_note,
                "games_with_basis": basis_games,
                "with_clips": with_m["clips"],
                "without_clips": without_m["clips"],
                "with_minutes": with_minutes,
                "without_minutes": without_minutes,
                "with_metrics": with_m,
                "without_metrics": without_m,
                "deltas": deltas,
                "highlights": highlights,
            }
        )

    results.sort(
        key=lambda r: (
            0 if (priority_player_id is not None and r["player_id"] == priority_player_id) else 1,
            0 if r["basis"] == "stints" else 1,
            -(r["with_clips"] + r["without_clips"]),
            r["jersey_number"],
            r["name"],
        )
    )
    return results


def _confidence_label(sample_clips: int, basis: str) -> str:
    if basis == "stints" and sample_clips >= 25:
        return "Hohe Basis"
    if basis == "stints" and sample_clips >= 10:
        return "Gute Basis"
    if sample_clips >= 20:
        return "Mittlere Basis"
    return "Kleine Stichprobe"


def _build_auto_insights(
    games_count: int,
    on_off_impact: list[dict[str, Any]],
    trends: dict[str, Any],
    plays_out: list[dict[str, Any]],
    shot_zones: dict[str, dict[str, Any]],
    cross_team_profile: Optional[dict[str, Any]] = None,
) -> list[dict[str, Any]]:
    candidates: list[tuple[float, dict[str, Any]]] = []

    # 1) On/Off impact insights
    for row in on_off_impact:
        pid = row["player_id"]
        name = row["name"]
        num = row["jersey_number"]
        p_label = f"#{num} {name}"
        wc = int(row["with_clips"])
        woc = int(row["without_clips"])
        if wc < 1 or woc < 1:
            continue
        total_c = wc + woc
        basis = row["basis"]
        basis_tag = "Stints" if basis == "stints" else "Heuristik ±90s"
        sample_note = f"Basis: {wc} mit / {woc} ohne Szenen in {row['games_with_basis']} Spiel(en) ({basis_tag})"
        conf = _confidence_label(total_c, basis)
        weight_mult = 1.25 if basis == "stints" else 0.9
        if total_c >= 10:
            weight_mult *= 1.15
        deltas = row["deltas"]

        # Technical errors
        te = deltas.get("tech_errors_rate") or {}
        if te.get("with_val") is not None and te.get("without_val") is not None and te.get("delta") is not None:
            pct_ch = te.get("pct_change")
            diff_abs = abs(float(te["delta"]))
            if diff_abs >= 0.4 and (te["with_val"] > 0 or te["without_val"] > 0):
                if te["is_improvement"] is True:
                    pct_txt = f"{abs(pct_ch):.0f} % weniger" if pct_ch is not None else f"{_fmt_de(diff_abs)} weniger"
                    text = (
                        f"Mit {p_label} passieren {pct_txt} technische Fehler "
                        f"({_fmt_de(te['with_val'])} statt {_fmt_de(te['without_val'])} pro 10 Szenen; "
                        f"Basis: {total_c} Szenen in {row['games_with_basis']} Spielen)."
                    )
                    score = (abs(pct_ch) if pct_ch is not None else diff_abs * 15.0) * weight_mult
                    candidates.append((score, {
                        "kind": "positive",
                        "category": "on_off",
                        "player_id": pid,
                        "title": f"Weniger Fehler mit {p_label}",
                        "text": text,
                        "confidence_label": conf,
                        "sample_note": sample_note,
                    }))
                elif te["is_improvement"] is False:
                    pct_txt = f"{abs(pct_ch):.0f} % mehr" if pct_ch is not None else f"{_fmt_de(diff_abs)} mehr"
                    text = (
                        f"Mit {p_label} treten {pct_txt} technische Fehler auf "
                        f"({_fmt_de(te['with_val'])} statt {_fmt_de(te['without_val'])} pro 10 Szenen)."
                    )
                    score = (abs(pct_ch) if pct_ch is not None else diff_abs * 15.0) * 0.9 * weight_mult
                    candidates.append((score, {
                        "kind": "warning",
                        "category": "on_off",
                        "player_id": pid,
                        "title": f"Erhöhte Fehlerquote mit {p_label}",
                        "text": text,
                        "confidence_label": conf,
                        "sample_note": sample_note,
                    }))

        # Fouls & penalties
        fl = deltas.get("fouls_rate") or {}
        if fl.get("with_val") is not None and fl.get("without_val") is not None and fl.get("delta") is not None:
            pct_ch = fl.get("pct_change")
            diff_abs = abs(float(fl["delta"]))
            if diff_abs >= 0.4 and (fl["with_val"] > 0 or fl["without_val"] > 0):
                if fl["is_improvement"] is True:
                    pct_txt = f"{abs(pct_ch):.0f} % weniger" if pct_ch is not None else f"{_fmt_de(diff_abs)} weniger"
                    text = (
                        f"Mit {p_label} entstehen {pct_txt} Fouls & Zeitstrafen "
                        f"({_fmt_de(fl['with_val'])} statt {_fmt_de(fl['without_val'])} pro 10 Szenen)."
                    )
                    score = (abs(pct_ch) if pct_ch is not None else diff_abs * 14.0) * 0.95 * weight_mult
                    candidates.append((score, {
                        "kind": "positive",
                        "category": "on_off",
                        "player_id": pid,
                        "title": f"Diszipliniertere Abwehr mit {p_label}",
                        "text": text,
                        "confidence_label": conf,
                        "sample_note": sample_note,
                    }))
                elif fl["is_improvement"] is False:
                    pct_txt = f"{abs(pct_ch):.0f} % mehr" if pct_ch is not None else f"{_fmt_de(diff_abs)} mehr"
                    text = (
                        f"Mit {p_label} entstehen {pct_txt} Fouls/Strafen "
                        f"({_fmt_de(fl['with_val'])} statt {_fmt_de(fl['without_val'])} pro 10 Szenen)."
                    )
                    score = (abs(pct_ch) if pct_ch is not None else diff_abs * 14.0) * 0.85 * weight_mult
                    candidates.append((score, {
                        "kind": "warning",
                        "category": "on_off",
                        "player_id": pid,
                        "title": f"Mehr Fouls/Strafen mit {p_label}",
                        "text": text,
                        "confidence_label": conf,
                        "sample_note": sample_note,
                    }))

        # Shot percentage
        sh = deltas.get("shot_pct") or {}
        if sh.get("delta") is not None and abs(float(sh["delta"])) >= 5.0:
            sign = "+" if sh["delta"] > 0 else ""
            if sh["is_improvement"] is True:
                text = (
                    f"Im Angriff ist die Wurfquote mit {p_label} um {sign}{_fmt_de(sh['delta'])} % höher "
                    f"({_fmt_de(sh['with_val'])} % statt {_fmt_de(sh['without_val'])} %)."
                )
                candidates.append((abs(sh["delta"]) * 2.1 * weight_mult, {
                    "kind": "positive",
                    "category": "on_off",
                    "player_id": pid,
                    "title": f"Höhere Wurfquote mit {p_label}",
                    "text": text,
                    "confidence_label": conf,
                    "sample_note": sample_note,
                }))
            elif sh["is_improvement"] is False:
                text = (
                    f"Im Angriff sinkt die Wurfquote mit {p_label} um {_fmt_de(sh['delta'])} % "
                    f"({_fmt_de(sh['with_val'])} % statt {_fmt_de(sh['without_val'])} %)."
                )
                candidates.append((abs(sh["delta"]) * 1.8 * weight_mult, {
                    "kind": "warning",
                    "category": "on_off",
                    "player_id": pid,
                    "title": f"Schwächere Wurfquote mit {p_label}",
                    "text": text,
                    "confidence_label": conf,
                    "sample_note": sample_note,
                }))

        # Goals against
        ga = deltas.get("goals_against_rate") or {}
        if ga.get("delta") is not None and abs(float(ga["delta"])) >= 0.4 and ga.get("is_improvement") is True:
            pct_ch = ga.get("pct_change")
            pct_txt = f"{abs(pct_ch):.0f} % weniger" if pct_ch is not None else f"{_fmt_de(abs(ga['delta']))} weniger"
            text = (
                f"Mit {p_label} fallen {pct_txt} Gegentore "
                f"({_fmt_de(ga['with_val'])} statt {_fmt_de(ga['without_val'])} pro 10 Szenen)."
            )
            candidates.append(((abs(pct_ch) if pct_ch else 20.0) * 0.9 * weight_mult, {
                "kind": "positive",
                "category": "on_off",
                "player_id": pid,
                "title": f"Stabilere Abwehr mit {p_label}",
                "text": text,
                "confidence_label": conf,
                "sample_note": sample_note,
            }))

        # Quality score
        qs = deltas.get("quality_score") or {}
        if qs.get("delta") is not None and abs(float(qs["delta"])) >= 8.0:
            sign = "+" if qs["delta"] > 0 else ""
            kind = "positive" if qs["is_improvement"] else "warning"
            text = (
                f"Der Qualitäts-Score liegt mit {p_label} bei {_fmt_de(qs['with_val'])} Pkt. "
                f"statt {_fmt_de(qs['without_val'])} Pkt. ({sign}{_fmt_de(qs['delta'])} Pkt.)."
            )
            candidates.append((abs(qs["delta"]) * 1.6 * weight_mult, {
                "kind": kind,
                "category": "on_off",
                "player_id": pid,
                "title": f"Gesamtwirkung {p_label}",
                "text": text,
                "confidence_label": conf,
                "sample_note": sample_note,
            }))

    # 2) Trend insights
    t_metrics = (trends or {}).get("metrics") or {}
    if (trends or {}).get("comparison_mode") != "insufficient":
        trend_note = f"{trends.get('early_label', '')} vs. {trends.get('late_label', '')}"
        for key, label in (
            ("shot_pct", "Wurfquote"),
            ("save_pct", "Fangquote"),
            ("tech_errors_per_game", "Tech. Fehler / Spiel"),
            ("quality_score", "Qualitäts-Score"),
            ("goals_per_game", "Tore / Spiel"),
        ):
            tm = t_metrics.get(key) or {}
            delta = tm.get("delta")
            if delta is None or tm.get("is_improvement") is None:
                continue
            unit = tm.get("unit") or ""
            unit_str = f" {unit}" if unit else ""
            sign = "+" if delta > 0 else ""
            kind = "positive" if tm["is_improvement"] else "warning"
            verb = "verbessert" if tm["is_improvement"] else "verschlechtert"
            candidates.append((min(60.0, abs(float(delta)) * 2.5 + 15.0), {
                "kind": kind,
                "category": "trend",
                "player_id": None,
                "title": f"Saisontrend {label}: {sign}{_fmt_de(delta)}{unit_str}",
                "text": (
                    f"{label} hat sich von {_fmt_de(tm.get('early'))}{unit_str} auf "
                    f"{_fmt_de(tm.get('late'))}{unit_str} {verb} ({sign}{_fmt_de(delta)}{unit_str})."
                ),
                "confidence_label": "Saisontrend" if games_count >= 3 else "2-Spiele-Vergleich",
                "sample_note": trend_note,
            }))

    # 3) Cross-team highlight
    if cross_team_profile and len(cross_team_profile.get("by_team") or []) >= 2:
        by_t = cross_team_profile["by_team"]
        p_info = cross_team_profile.get("player") or {}
        scored_teams = [t for t in by_t if t.get("shot_pct") is not None or t.get("quality_score") is not None]
        if len(scored_teams) >= 2:
            t1, t2 = scored_teams[0], scored_teams[1]
            t1_nums = ", ".join(f"#{n}" for n in (t1.get("jersey_numbers_used") or [])) or "–"
            t2_nums = ", ".join(f"#{n}" for n in (t2.get("jersey_numbers_used") or [])) or "–"
            candidates.append((48.0, {
                "kind": "info",
                "category": "team",
                "player_id": p_info.get("id"),
                "title": f"Team-Vergleich für {p_info.get('name', 'Spieler')}",
                "text": (
                    f"{t1['team_name']} ({t1_nums}): {t1['goals']} Tore, {_fmt_de(t1['shot_pct'])} % Wurfquote — "
                    f"vs. {t2['team_name']} ({t2_nums}): {t2['goals']} Tore, {_fmt_de(t2['shot_pct'])} % Wurfquote."
                ),
                "confidence_label": "Cross-Team",
                "sample_note": f"{cross_team_profile['total_games']} Spiele in {cross_team_profile['teams_count']} Teams",
            }))

    # 4) Best play / shot zone info
    if plays_out:
        best = plays_out[0]
        if best.get("clips", 0) >= 2 and best.get("success_pct") is not None:
            candidates.append((25.0, {
                "kind": "info",
                "category": "team",
                "player_id": None,
                "title": f"Stärkster Spielzug: {best['play_name']}",
                "text": (
                    f"„{best['play_name']}“ erreicht {_fmt_de(best['success_pct'])} % Erfolgsquote "
                    f"aus {best['clips']} Szenen ({best['goals']} Tore)."
                ),
                "confidence_label": "Spielzug-Check",
                "sample_note": f"{best['clips']} Clips",
            }))

    if shot_zones:
        weak_zone = None
        for zrec in shot_zones.values():
            gk_tot = int(zrec.get("saves", 0)) + int(zrec.get("goals_against", 0))
            if gk_tot >= 3 and zrec.get("save_pct") is not None:
                if weak_zone is None or zrec["save_pct"] < weak_zone["save_pct"]:
                    weak_zone = zrec
        if weak_zone is not None and weak_zone["save_pct"] < 35.0:
            candidates.append((22.0, {
                "kind": "warning",
                "category": "team",
                "player_id": None,
                "title": f"Schwache Torzone {weak_zone['zone']}",
                "text": (
                    f"In Torzone {weak_zone['zone']} liegt die Fangquote bei nur {_fmt_de(weak_zone['save_pct'])} % "
                    f"({weak_zone['saves']} Paraden / {weak_zone['goals_against']} Gegentore)."
                ),
                "confidence_label": "Wurfbild",
                "sample_note": f"{weak_zone['saves'] + weak_zone['goals_against']} gegnerische Würfe",
            }))

    candidates.sort(key=lambda item: -item[0])
    # Deduplicate by (category, player_id, title)
    out: list[dict[str, Any]] = []
    seen: set[tuple[Any, Any, str]] = set()
    for _score, card in candidates:
        key = (card.get("category"), card.get("player_id"), card.get("title", ""))
        if key in seen:
            continue
        seen.add(key)
        out.append(card)
        if len(out) >= 8:
            break
    return out


def compute_season_stats(
    video_ids: Optional[list[int]] = None,
    team_id: Optional[int] = None,
    player_id: Optional[int] = None,
    cross_team_player_id: Optional[int] = None,
) -> dict[str, Any]:
    """Compute comprehensive chronological season statistics, cross-team player profile, on/off impact & auto insights."""
    ct_pid: Optional[int] = None
    if cross_team_player_id not in (None, "", 0, "0"):
        try:
            ct_pid = int(cross_team_player_id)
        except (ValueError, TypeError):
            ct_pid = None

    # Explicit empty video_ids -> only allowed if cross_team_player_id is set
    if video_ids is not None and len(video_ids) == 0 and ct_pid is None:
        return _empty_season_response(team_id)

    clean_ids: Optional[list[int]] = None
    if video_ids is not None:
        clean_ids = []
        for raw_id in video_ids:
            try:
                clean_ids.append(int(raw_id))
            except (ValueError, TypeError):
                continue
        if not clean_ids and ct_pid is None:
            return _empty_season_response(team_id)
        if not clean_ids:
            clean_ids = None

    effective_player_filter: Optional[int] = int(player_id) if player_id is not None else ct_pid

    with get_db() as conn:
        has_memberships = _table_exists(conn, "player_team_memberships")
        has_lineup = _table_exists(conn, "video_lineup")
        has_stints = _table_exists(conn, "player_stints")

        # Load cross-team player metadata upfront if requested
        ct_player_row = None
        ct_memberships: list[dict[str, Any]] = []
        if ct_pid is not None:
            ct_player_row = conn.execute(
                """
                SELECT p.*, t.name AS primary_team_name
                FROM players p
                LEFT JOIN teams t ON t.id = p.team_id
                WHERE p.id = ?
                """,
                (ct_pid,),
            ).fetchone()
            if has_memberships and ct_player_row:
                mrows = conn.execute(
                    """
                    SELECT m.*, t.name AS team_name
                    FROM player_team_memberships m
                    LEFT JOIN teams t ON t.id = m.team_id
                    WHERE m.player_id = ?
                    ORDER BY t.name ASC, m.id ASC
                    """,
                    (ct_pid,),
                ).fetchall()
                for m in mrows:
                    ct_memberships.append({
                        "id": int(m["id"]),
                        "team_id": int(m["team_id"]),
                        "team_name": str(m["team_name"] or f"Team #{m['team_id']}"),
                        "jersey_number": int(m["jersey_number"]),
                        "position": str(m["position"] or ""),
                        "role_label": str(m["role_label"] or ""),
                    })
            if not ct_memberships and ct_player_row and ct_player_row["team_id"] is not None:
                ct_memberships.append({
                    "id": None,
                    "team_id": int(ct_player_row["team_id"]),
                    "team_name": str(ct_player_row["primary_team_name"] or f"Team #{ct_player_row['team_id']}"),
                    "jersey_number": int(ct_player_row["jersey_number"]),
                    "position": str(ct_player_row["position"] or ""),
                    "role_label": "Hauptteam",
                })

            if clean_ids is None:
                auto_vids = _find_player_video_ids(conn, ct_pid)
                if not auto_vids:
                    empty_profile = None
                    if ct_player_row:
                        empty_profile = {
                            "player": {
                                "id": int(ct_player_row["id"]),
                                "name": str(ct_player_row["name"]),
                                "position": str(ct_player_row["position"] or ""),
                                "handedness": str(ct_player_row["handedness"] or ""),
                                "memberships": ct_memberships,
                            },
                            "total_games": 0,
                            "teams_count": len(ct_memberships),
                            "by_team": [],
                            "game_history": [],
                        }
                    return _empty_season_response(team_id, cross_team_player_id=ct_pid, cross_team_profile=empty_profile)
                clean_ids = auto_vids

        sql = """
            SELECT v.*, t.name AS team_name
            FROM videos v
            LEFT JOIN teams t ON t.id = v.team_id
            WHERE 1=1
        """
        params: list[Any] = []
        if clean_ids is not None:
            placeholders = ",".join("?" for _ in clean_ids)
            sql += f" AND v.id IN ({placeholders})"
            params.extend(clean_ids)
        if team_id is not None and ct_pid is None:
            sql += " AND v.team_id = ?"
            params.append(int(team_id))

        vrows = conn.execute(sql, params).fetchall()
        videos = [dict(r) for r in vrows]
        if not videos:
            return _empty_season_response(team_id, cross_team_player_id=ct_pid)

        videos.sort(key=_video_sort_key)
        selected_vids = [int(v["id"]) for v in videos]
        placeholders = ",".join("?" for _ in selected_vids)

        # Load ALL clips for selected videos (unfiltered) so On/Off impact has full context!
        all_crows = conn.execute(
            f"""
            SELECT c.*,
                   p.name AS player_name, p.jersey_number, p.position AS player_position,
                   pl.name AS play_name,
                   COALESCE(pl.side, 'own') AS play_side,
                   COALESCE(pl.opponent_name, '') AS play_opponent_name
            FROM clips c
            LEFT JOIN players p ON p.id = c.player_id
            LEFT JOIN plays pl ON pl.id = c.play_id
            WHERE c.video_id IN ({placeholders})
            ORDER BY c.video_id ASC, c.start_time ASC, c.id ASC
            """,
            selected_vids,
        ).fetchall()

        all_clips_by_video: dict[int, list[dict[str, Any]]] = defaultdict(list)
        clips_by_video: dict[int, list[dict[str, Any]]] = defaultdict(list)
        for r in all_crows:
            d = dict(r)
            d["tags"] = safe_json_loads(d.pop("tags_json", "[]"), [])
            vid_i = int(d["video_id"])
            all_clips_by_video[vid_i].append(d)
            if effective_player_filter is None or d.get("player_id") == effective_player_filter:
                clips_by_video[vid_i].append(d)

        # Load lineup overrides, memberships, players defaults, and stints for jersey resolution & on/off
        lineup_map: dict[tuple[int, int], int] = {}
        lineup_played_players: dict[int, set[int]] = defaultdict(set)
        if has_lineup:
            lrows = conn.execute(
                f"SELECT video_id, player_id, jersey_number, played FROM video_lineup WHERE video_id IN ({placeholders})",
                selected_vids,
            ).fetchall()
            for lr in lrows:
                vid_i = int(lr["video_id"])
                pid_i = int(lr["player_id"])
                lineup_map[(vid_i, pid_i)] = int(lr["jersey_number"])
                if int(lr["played"] if lr["played"] is not None else 1):
                    lineup_played_players[vid_i].add(pid_i)

        stints_by_video_player: dict[int, dict[int, list[tuple[float, Optional[float]]]]] = defaultdict(lambda: defaultdict(list))
        stint_player_ids: set[int] = set()
        if has_stints:
            srows = conn.execute(
                f"SELECT video_id, player_id, start_time, end_time FROM player_stints WHERE video_id IN ({placeholders}) ORDER BY start_time ASC",
                selected_vids,
            ).fetchall()
            for sr in srows:
                vid_i = int(sr["video_id"])
                pid_i = int(sr["player_id"])
                st = float(sr["start_time"] or 0.0)
                et = float(sr["end_time"]) if sr["end_time"] is not None else None
                stints_by_video_player[vid_i][pid_i].append((st, et))
                stint_player_ids.add(pid_i)

        membership_map: dict[tuple[int, int], int] = {}
        if has_memberships:
            for mr in conn.execute("SELECT player_id, team_id, jersey_number FROM player_team_memberships").fetchall():
                membership_map[(int(mr["player_id"]), int(mr["team_id"]))] = int(mr["jersey_number"])

        # Load player directory for all involved players
        player_default_map: dict[int, int] = {}
        player_info: dict[int, dict[str, Any]] = {}
        for pr in conn.execute("SELECT id, name, jersey_number, position, team_id FROM players").fetchall():
            pid_i = int(pr["id"])
            player_default_map[pid_i] = int(pr["jersey_number"])
            player_info[pid_i] = {
                "player_id": pid_i,
                "name": str(pr["name"] or f"Spieler #{pid_i}"),
                "jersey_number": int(pr["jersey_number"]),
                "position": str(pr["position"] or ""),
                "team_id": pr["team_id"],
            }

    # Team-level & per-game accumulation
    total_bucket = _empty_counters()
    games: list[dict[str, Any]] = []
    player_meta: dict[int, dict[str, Any]] = {}
    player_total: dict[int, dict[str, Any]] = defaultdict(_empty_counters)
    player_per_video: dict[int, dict[int, dict[str, Any]]] = defaultdict(lambda: defaultdict(_empty_counters))
    play_stats: dict[int, dict[str, Any]] = {}
    shot_zones: dict[str, dict[str, Any]] = {
        str(z): {
            "zone": z,
            "saves": 0,
            "goals_against": 0,
            "goals": 0,
            "misses": 0,
            "total": 0,
            "save_pct": None,
        }
        for z in range(1, 10)
    }
    opponent_groups: dict[str, dict[str, Any]] = {}

    # Cross-team accumulators
    ct_team_buckets: dict[int, dict[str, Any]] = {}
    ct_game_history: list[dict[str, Any]] = []

    for v in videos:
        vid = int(v["id"])
        v_team_id = int(v["team_id"]) if v.get("team_id") is not None else None
        v_team_name = str(v.get("team_name") or ("Ohne Team" if v_team_id is None else f"Team #{v_team_id}"))
        vclips = clips_by_video.get(vid, [])
        g_bucket = _empty_counters()
        match_date = str(v.get("match_date") or "").strip()
        created_at = str(v.get("created_at") or "").strip()
        sort_date = match_date or (created_at[:10] if created_at else "")
        opponent_name = str(v.get("opponent") or "").strip()
        opp_notes = str(v.get("opponent_notes") or "").strip()

        for c in vclips:
            _accumulate_clip(total_bucket, c)
            _accumulate_clip(g_bucket, c)

            # Player stats
            pid = c.get("player_id")
            if pid is not None:
                pid_int = int(pid)
                if pid_int not in player_meta:
                    player_meta[pid_int] = {
                        "player_id": pid_int,
                        "name": c.get("player_name") or f"Spieler #{pid_int}",
                        "jersey_number": int(c["jersey_number"]) if c.get("jersey_number") is not None else 0,
                        "position": str(c.get("player_position") or ""),
                    }
                _accumulate_clip(player_total[pid_int], c)
                _accumulate_clip(player_per_video[pid_int][vid], c)

            # Play stats
            play_id = c.get("play_id")
            if play_id is not None:
                pl_int = int(play_id)
                if pl_int not in play_stats:
                    play_stats[pl_int] = {
                        "play_id": pl_int,
                        "play_name": str(c.get("play_name") or f"Spielzug #{pl_int}"),
                        "side": str(c.get("play_side") or "own"),
                        "opponent_name": str(c.get("play_opponent_name") or ""),
                        "clips": 0,
                        "goals": 0,
                        "misses": 0,
                        "tech_errors": 0,
                        "good": 0,
                    }
                ps = play_stats[pl_int]
                tag_set = {str(t).strip().lower() for t in (c.get("tags") or []) if t}
                ps["clips"] += 1
                if "tor" in tag_set:
                    ps["goals"] += 1
                if "fehlwurf" in tag_set:
                    ps["misses"] += 1
                if "tech_fehler" in tag_set:
                    ps["tech_errors"] += 1
                if str(c.get("rating") or "").lower() == "good":
                    ps["good"] += 1

            # Aggregated 3x3 goal shot zones (1..9)
            sz = c.get("shot_zone")
            if sz is not None:
                try:
                    sz_int = int(sz)
                except (ValueError, TypeError):
                    sz_int = 0
                if 1 <= sz_int <= 9:
                    zrec = shot_zones[str(sz_int)]
                    zrec["total"] += 1
                    outcome = str(c.get("shot_outcome") or "").strip().lower()
                    tag_set = {str(t).strip().lower() for t in (c.get("tags") or []) if t}
                    if outcome == "save" or (not outcome and "parade" in tag_set):
                        zrec["saves"] += 1
                    elif outcome == "goal_against" or "gegentor" in tag_set or (outcome == "goal" and "tor" not in tag_set):
                        zrec["goals_against"] += 1
                    elif outcome == "goal" and "tor" in tag_set:
                        zrec["goals"] += 1
                    elif outcome == "miss" or "fehlwurf" in tag_set:
                        zrec["misses"] += 1

        g_fin = _finalize_counters(g_bucket, games_count=1)
        games.append(
            {
                "video_id": vid,
                "title": str(v.get("title") or f"Video {vid}"),
                "opponent": opponent_name,
                "opponent_notes": opp_notes,
                "match_date": match_date,
                "sort_date": sort_date,
                "team_id": v_team_id,
                "team_name": v_team_name,
                "clips": g_fin["clips"],
                "goals": g_fin["goals"],
                "misses": g_fin["misses"],
                "shots": g_fin["shots"],
                "shot_pct": g_fin["shot_pct"],
                "saves": g_fin["saves"],
                "goals_against": g_fin["goals_against"],
                "gk_shots": g_fin["gk_shots"],
                "save_pct": g_fin["save_pct"],
                "assists": g_fin["assists"],
                "tech_errors": g_fin["tech_errors"],
                "fouls": g_fin["fouls"],
                "steals": g_fin["steals"],
                "fastbreaks": g_fin["fastbreaks"],
                "rating_counts": g_fin["rating_counts"],
                "good_pct": g_fin["good_pct"],
                "improve_pct": g_fin["improve_pct"],
                "quality_score": g_fin["quality_score"],
                "opponent_tags": dict(g_bucket["opponent_tags"]),
            }
        )

        # Cross-team accumulation for the target player
        if ct_pid is not None and ct_player_row is not None:
            ct_clips = [c for c in all_clips_by_video.get(vid, []) if c.get("player_id") == ct_pid]
            ct_g_bucket = _empty_counters()
            for c in ct_clips:
                _accumulate_clip(ct_g_bucket, c)
            ct_g_fin = _finalize_counters(ct_g_bucket, games_count=1)
            jersey_in_game = _resolve_jersey_number(
                ct_pid, vid, v_team_id, lineup_map, membership_map, player_default_map
            )
            t_key = v_team_id if v_team_id is not None else -1
            if t_key not in ct_team_buckets:
                ct_team_buckets[t_key] = {
                    "team_id": v_team_id,
                    "team_name": v_team_name,
                    "jersey_numbers_used": set(),
                    "games": 0,
                    "bucket": _empty_counters(),
                }
            tb = ct_team_buckets[t_key]
            tb["games"] += 1
            tb["jersey_numbers_used"].add(int(jersey_in_game))
            for c in ct_clips:
                _accumulate_clip(tb["bucket"], c)

            ct_game_history.append(
                {
                    "video_id": vid,
                    "title": str(v.get("title") or f"Video {vid}"),
                    "team_id": v_team_id,
                    "team_name": v_team_name,
                    "jersey_number_in_game": int(jersey_in_game),
                    "opponent": opponent_name,
                    "match_date": match_date,
                    "sort_date": sort_date,
                    "clips": ct_g_fin["clips"],
                    "goals": ct_g_fin["goals"],
                    "misses": ct_g_fin["misses"],
                    "shots": ct_g_fin["shots"],
                    "shot_pct": ct_g_fin["shot_pct"],
                    "saves": ct_g_fin["saves"],
                    "goals_against": ct_g_fin["goals_against"],
                    "save_pct": ct_g_fin["save_pct"],
                    "assists": ct_g_fin["assists"],
                    "tech_errors": ct_g_fin["tech_errors"],
                    "fouls": ct_g_fin["fouls"],
                    "steals": ct_g_fin["steals"],
                    "fastbreaks": ct_g_fin["fastbreaks"],
                    "good_pct": ct_g_fin["good_pct"],
                    "quality_score": ct_g_fin["quality_score"],
                }
            )

        # Group opponent scouting
        opp_key = opponent_name or "Unbekannter Gegner"
        if opp_key not in opponent_groups:
            opponent_groups[opp_key] = {
                "opponent": opp_key,
                "games": 0,
                "video_ids": [],
                "match_dates": [],
                "clips": 0,
                "goals": 0,
                "goals_against": 0,
                "tags": Counter(),
                "notes": [],
            }
        og = opponent_groups[opp_key]
        og["games"] += 1
        og["video_ids"].append(vid)
        if sort_date:
            og["match_dates"].append(sort_date)
        og["clips"] += g_fin["clips"]
        og["goals"] += g_fin["goals"]
        og["goals_against"] += g_fin["goals_against"]
        og["tags"].update(g_bucket["opponent_tags"])
        if opp_notes and opp_notes not in og["notes"]:
            og["notes"].append(opp_notes)

    # Finalize shot zone save%
    for zrec in shot_zones.values():
        zrec["save_pct"] = _pct(zrec["saves"], zrec["saves"] + zrec["goals_against"])

    # Finalize summary & team trends
    summary_raw = _finalize_counters(total_bucket, games_count=len(games))
    summary = {
        "games": len(games),
        "clips": summary_raw["clips"],
        "goals": summary_raw["goals"],
        "misses": summary_raw["misses"],
        "shots": summary_raw["shots"],
        "shot_pct": summary_raw["shot_pct"],
        "saves": summary_raw["saves"],
        "goals_against": summary_raw["goals_against"],
        "gk_shots": summary_raw["gk_shots"],
        "save_pct": summary_raw["save_pct"],
        "assists": summary_raw["assists"],
        "tech_errors": summary_raw["tech_errors"],
        "fouls": summary_raw["fouls"],
        "steals": summary_raw["steals"],
        "fastbreaks": summary_raw["fastbreaks"],
        "rating_counts": summary_raw["rating_counts"],
        "good_pct": summary_raw["good_pct"],
        "improve_pct": summary_raw["improve_pct"],
        "quality_score": summary_raw["quality_score"],
    }
    trends = _compute_trends(games, include_team_only=True)

    # Build individual player season rows + chronological history + trends
    players_out: list[dict[str, Any]] = []
    for pid_int, meta in player_meta.items():
        vid_map = player_per_video[pid_int]
        history: list[dict[str, Any]] = []
        for g in games:
            vid = int(g["video_id"])
            if vid not in vid_map:
                continue
            p_g = _finalize_counters(vid_map[vid], games_count=1)
            history.append(
                {
                    "video_id": vid,
                    "match_date": g["match_date"],
                    "sort_date": g["sort_date"],
                    "opponent": g["opponent"],
                    "title": g["title"],
                    "team_id": g["team_id"],
                    "team_name": g["team_name"],
                    "jersey_number_in_game": _resolve_jersey_number(
                        pid_int, vid, g["team_id"], lineup_map, membership_map, player_default_map
                    ),
                    "clips": p_g["clips"],
                    "goals": p_g["goals"],
                    "misses": p_g["misses"],
                    "shots": p_g["shots"],
                    "shot_pct": p_g["shot_pct"],
                    "saves": p_g["saves"],
                    "goals_against": p_g["goals_against"],
                    "gk_shots": p_g["gk_shots"],
                    "save_pct": p_g["save_pct"],
                    "assists": p_g["assists"],
                    "tech_errors": p_g["tech_errors"],
                    "fouls": p_g["fouls"],
                    "steals": p_g["steals"],
                    "fastbreaks": p_g["fastbreaks"],
                    "rating_counts": p_g["rating_counts"],
                    "good_pct": p_g["good_pct"],
                    "quality_score": p_g["quality_score"],
                }
            )
        games_played = len(history)
        p_tot = _finalize_counters(player_total[pid_int], games_count=games_played)
        p_trends = _compute_trends(history, include_team_only=False)["metrics"]
        is_gk = meta["position"].upper() == "TW"
        players_out.append(
            {
                "player_id": pid_int,
                "name": meta["name"],
                "jersey_number": meta["jersey_number"],
                "position": meta["position"],
                "is_goalkeeper": is_gk,
                "games_played": games_played,
                "clips": p_tot["clips"],
                "goals": p_tot["goals"],
                "misses": p_tot["misses"],
                "shots": p_tot["shots"],
                "shot_pct": p_tot["shot_pct"],
                "saves": p_tot["saves"],
                "goals_against": p_tot["goals_against"],
                "gk_shots": p_tot["gk_shots"],
                "save_pct": p_tot["save_pct"],
                "assists": p_tot["assists"],
                "tech_errors": p_tot["tech_errors"],
                "fouls": p_tot["fouls"],
                "steals": p_tot["steals"],
                "fastbreaks": p_tot["fastbreaks"],
                "rating_counts": p_tot["rating_counts"],
                "good_pct": p_tot["good_pct"],
                "improve_pct": p_tot["improve_pct"],
                "quality_score": p_tot["quality_score"],
                "goals_per_game": p_tot["goals_per_game"],
                "tech_errors_per_game": p_tot["tech_errors_per_game"],
                "trends": p_trends,
                "game_history": history,
            }
        )

    players_out.sort(key=lambda p: (p["jersey_number"], p["name"]))

    # Finalize cross_team_profile
    cross_team_profile: Optional[dict[str, Any]] = None
    if ct_pid is not None and ct_player_row is not None:
        by_team: list[dict[str, Any]] = []
        for tb in ct_team_buckets.values():
            tf = _finalize_counters(tb["bucket"], games_count=tb["games"])
            by_team.append(
                {
                    "team_id": tb["team_id"],
                    "team_name": tb["team_name"],
                    "jersey_numbers_used": sorted(tb["jersey_numbers_used"]),
                    "games": tb["games"],
                    "clips": tf["clips"],
                    "goals": tf["goals"],
                    "misses": tf["misses"],
                    "shots": tf["shots"],
                    "shot_pct": tf["shot_pct"],
                    "saves": tf["saves"],
                    "goals_against": tf["goals_against"],
                    "save_pct": tf["save_pct"],
                    "assists": tf["assists"],
                    "tech_errors": tf["tech_errors"],
                    "fouls": tf["fouls"],
                    "steals": tf["steals"],
                    "fastbreaks": tf["fastbreaks"],
                    "good_pct": tf["good_pct"],
                    "quality_score": tf["quality_score"],
                }
            )
        by_team.sort(key=lambda t: (-t["games"], t["team_name"]))
        cross_team_profile = {
            "player": {
                "id": int(ct_player_row["id"]),
                "name": str(ct_player_row["name"]),
                "position": str(ct_player_row["position"] or ""),
                "handedness": str(ct_player_row["handedness"] or ""),
                "memberships": ct_memberships,
            },
            "total_games": len(ct_game_history),
            "teams_count": len(by_team),
            "by_team": by_team,
            "game_history": ct_game_history,
        }

    # Play success rates
    plays_out: list[dict[str, Any]] = []
    for ps in play_stats.values():
        denom = ps["goals"] + ps["misses"] + ps["tech_errors"]
        if denom > 0:
            success_pct = _pct(ps["goals"], denom)
        else:
            success_pct = _pct(ps["good"], ps["clips"])
        plays_out.append({**ps, "success_pct": success_pct})
    plays_out.sort(key=lambda p: (-(p["success_pct"] or 0.0), -p["clips"], p["play_name"]))

    # Opponent tags & scouting list
    opponent_tags_out = [
        {"tag": tag, "label": TAG_LABELS.get(tag, tag), "count": int(cnt)}
        for tag, cnt in total_bucket["opponent_tags"].most_common()
    ]
    opponents_out = []
    for og in opponent_groups.values():
        top_tags = [
            {"tag": tag, "label": TAG_LABELS.get(tag, tag), "count": int(cnt)}
            for tag, cnt in og["tags"].most_common(5)
        ]
        opponents_out.append(
            {
                "opponent": og["opponent"],
                "games": og["games"],
                "video_ids": og["video_ids"],
                "match_dates": og["match_dates"],
                "clips": og["clips"],
                "goals": og["goals"],
                "goals_against": og["goals_against"],
                "top_tags": top_tags,
                "notes": og["notes"],
            }
        )
    opponents_out.sort(key=lambda o: (-o["games"], o["opponent"]))

    # On/Off Impact & Auto Insights
    on_off_impact = _build_on_off_impact(
        videos=videos,
        all_clips_by_video=all_clips_by_video,
        stints_by_video_player=stints_by_video_player,
        lineup_played_players=lineup_played_players,
        player_info=player_info,
        priority_player_id=effective_player_filter,
    )
    auto_insights = _build_auto_insights(
        games_count=len(games),
        on_off_impact=on_off_impact,
        trends=trends,
        plays_out=plays_out,
        shot_zones=shot_zones,
        cross_team_profile=cross_team_profile,
    )

    dates = [g["sort_date"] for g in games if g["sort_date"]]
    date_range = {"from": dates[0] if dates else "", "to": dates[-1] if dates else ""}

    return {
        "video_count": len(games),
        "video_ids": [int(g["video_id"]) for g in games],
        "team_id": team_id,
        "cross_team_player_id": ct_pid,
        "date_range": date_range,
        "summary": summary,
        "trends": trends,
        "games": games,
        "players": players_out,
        "plays": plays_out,
        "shot_zones": shot_zones,
        "opponent_tags": opponent_tags_out,
        "opponents": opponents_out,
        "cross_team_profile": cross_team_profile,
        "on_off_impact": on_off_impact,
        "auto_insights": auto_insights,
    }


def _fmt_csv_val(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float):
        return f"{val:.1f}".replace(".", ",")
    return str(val)


def build_season_csv(stats: dict[str, Any], lang: str = "de") -> str:
    """Build a UTF-8 BOM semicolon-delimited CSV from season stats in the selected locale."""
    norm_lang = normalize_lang(lang)
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")

    def _lbl(key: str) -> str:
        return i18n_t(f"season.{key}", norm_lang)

    def _fmt_val(val: Any) -> str:
        if val is None:
            return ""
        if isinstance(val, float):
            formatted = f"{val:.1f}"
            return formatted if norm_lang == "en" else formatted.replace(".", ",")
        return str(val)

    writer.writerow([_lbl("csv_title")])
    dr = stats.get("date_range") or {}
    writer.writerow([_lbl("csv_period"), f"{dr.get('from', '')} – {dr.get('to', '')}".strip(" –")])
    writer.writerow([])

    # Summary
    s = stats.get("summary") or {}
    writer.writerow([_lbl("csv_team_overview")])
    writer.writerow([
        _lbl("csv_metric"),
        _lbl("csv_value"),
        _lbl("csv_early"),
        _lbl("csv_late"),
        _lbl("csv_delta"),
        _lbl("csv_eval"),
    ])
    t_metrics = (stats.get("trends") or {}).get("metrics") or {}

    def _trend_row(label: str, val: Any, metric_key: Optional[str] = None) -> list[str]:
        tm = t_metrics.get(metric_key) if metric_key else None
        if tm:
            imp = (
                _lbl("csv_improved")
                if tm.get("is_improvement") is True
                else (_lbl("csv_declined") if tm.get("is_improvement") is False else _lbl("csv_stable"))
            )
            return [label, _fmt_val(val), _fmt_val(tm.get("early")), _fmt_val(tm.get("late")), _fmt_val(tm.get("delta")), imp]
        return [label, _fmt_val(val), "", "", "", ""]

    writer.writerow(_trend_row(_lbl("csv_games"), s.get("games")))
    writer.writerow(_trend_row(_lbl("csv_clips"), s.get("clips")))
    writer.writerow(_trend_row(_lbl("csv_goals"), s.get("goals"), "goals_per_game"))
    writer.writerow(_trend_row(_lbl("csv_misses"), s.get("misses")))
    writer.writerow(_trend_row(_lbl("csv_shot_pct"), s.get("shot_pct"), "shot_pct"))
    writer.writerow(_trend_row(_lbl("csv_saves"), s.get("saves")))
    writer.writerow(_trend_row(_lbl("csv_goals_against"), s.get("goals_against")))
    writer.writerow(_trend_row(_lbl("csv_save_pct"), s.get("save_pct"), "save_pct"))
    writer.writerow(_trend_row(_lbl("csv_assists"), s.get("assists")))
    writer.writerow(_trend_row(_lbl("csv_tech_errors"), s.get("tech_errors"), "tech_errors_per_game"))
    writer.writerow(_trend_row(_lbl("csv_fouls"), s.get("fouls")))
    writer.writerow(_trend_row(_lbl("csv_steals"), s.get("steals"), "steals_per_game"))
    writer.writerow(_trend_row(_lbl("csv_fastbreaks"), s.get("fastbreaks")))
    writer.writerow(_trend_row(_lbl("csv_good_pct"), s.get("good_pct"), "good_pct"))
    writer.writerow(_trend_row(_lbl("csv_quality_score"), s.get("quality_score"), "quality_score"))
    writer.writerow([])

    # Cross-Team Comparison (if active)
    ctp = stats.get("cross_team_profile")
    if ctp:
        p = ctp.get("player") or {}
        writer.writerow([_lbl("csv_cross_team")])
        writer.writerow([
            _lbl("csv_player"), p.get("name", ""),
            _lbl("csv_position"), translate_position(p.get("position", ""), norm_lang, abbr=True),
            _lbl("csv_teams"), ctp.get("teams_count", 0),
            _lbl("csv_games"), ctp.get("total_games", 0),
        ])
        writer.writerow([
            _lbl("csv_team"), _lbl("csv_jerseys"), _lbl("csv_games"), _lbl("csv_clips"),
            _lbl("csv_goals"), _lbl("csv_shots"), _lbl("csv_shot_pct"), _lbl("csv_saves"),
            _lbl("csv_save_pct"), _lbl("csv_assists"), _lbl("csv_tech_errors"), _lbl("csv_fouls"),
            _lbl("csv_good_pct"), _lbl("csv_quality_score"),
        ])
        for t in ctp.get("by_team") or []:
            nums = ", ".join(f"#{n}" for n in (t.get("jersey_numbers_used") or []))
            writer.writerow([
                t.get("team_name", ""),
                nums,
                _fmt_val(t.get("games")),
                _fmt_val(t.get("clips")),
                _fmt_val(t.get("goals")),
                _fmt_val(t.get("shots")),
                _fmt_val(t.get("shot_pct")),
                _fmt_val(t.get("saves")),
                _fmt_val(t.get("save_pct")),
                _fmt_val(t.get("assists")),
                _fmt_val(t.get("tech_errors")),
                _fmt_val(t.get("fouls")),
                _fmt_val(t.get("good_pct")),
                _fmt_val(t.get("quality_score")),
            ])
        writer.writerow([])

    # Games
    writer.writerow([_lbl("csv_game_history")])
    writer.writerow([
        _lbl("csv_date"), _lbl("csv_team"), _lbl("csv_title_col"), _lbl("csv_opponent"),
        _lbl("csv_clips"), _lbl("csv_goals"), _lbl("csv_misses"), _lbl("csv_shot_pct"),
        _lbl("csv_saves"), _lbl("csv_goals_against"), _lbl("csv_save_pct"), _lbl("csv_assists"),
        _lbl("csv_tech_errors"), _lbl("csv_fouls"), _lbl("csv_steals"), _lbl("csv_fastbreaks"),
        _lbl("csv_quality_score"), _lbl("csv_opponent_notes"),
    ])
    for g in stats.get("games") or []:
        writer.writerow([
            g.get("match_date") or g.get("sort_date") or "",
            g.get("team_name", ""),
            g.get("title", ""),
            g.get("opponent", ""),
            _fmt_val(g.get("clips")),
            _fmt_val(g.get("goals")),
            _fmt_val(g.get("misses")),
            _fmt_val(g.get("shot_pct")),
            _fmt_val(g.get("saves")),
            _fmt_val(g.get("goals_against")),
            _fmt_val(g.get("save_pct")),
            _fmt_val(g.get("assists")),
            _fmt_val(g.get("tech_errors")),
            _fmt_val(g.get("fouls")),
            _fmt_val(g.get("steals")),
            _fmt_val(g.get("fastbreaks")),
            _fmt_val(g.get("quality_score")),
            g.get("opponent_notes", ""),
        ])
    writer.writerow([])

    # Players
    writer.writerow([_lbl("csv_players_table")])
    writer.writerow([
        "#", "Name", _lbl("csv_position"), _lbl("csv_games"), _lbl("csv_clips"),
        _lbl("csv_goals"), _lbl("csv_misses"), _lbl("csv_shot_pct"), _lbl("csv_delta_shot"),
        _lbl("csv_saves"), _lbl("csv_goals_against"), _lbl("csv_save_pct"), _lbl("csv_delta_save"),
        _lbl("csv_assists"), _lbl("csv_tech_errors"), _lbl("csv_fouls"), _lbl("csv_steals"),
        _lbl("csv_good_pct"), _lbl("csv_quality_score"), _lbl("csv_delta_score"),
    ])
    for p in stats.get("players") or []:
        pt = p.get("trends") or {}
        writer.writerow([
            p.get("jersey_number", ""),
            p.get("name", ""),
            translate_position(p.get("position", ""), norm_lang, abbr=True),
            _fmt_val(p.get("games_played")),
            _fmt_val(p.get("clips")),
            _fmt_val(p.get("goals")),
            _fmt_val(p.get("misses")),
            _fmt_val(p.get("shot_pct")),
            _fmt_val((pt.get("shot_pct") or {}).get("delta")),
            _fmt_val(p.get("saves")),
            _fmt_val(p.get("goals_against")),
            _fmt_val(p.get("save_pct")),
            _fmt_val((pt.get("save_pct") or {}).get("delta")),
            _fmt_val(p.get("assists")),
            _fmt_val(p.get("tech_errors")),
            _fmt_val(p.get("fouls")),
            _fmt_val(p.get("steals")),
            _fmt_val(p.get("good_pct")),
            _fmt_val(p.get("quality_score")),
            _fmt_val((pt.get("quality_score") or {}).get("delta")),
        ])
    writer.writerow([])

    # On/Off Impact
    on_off = stats.get("on_off_impact") or []
    if on_off:
        writer.writerow([_lbl("csv_on_off")])
        writer.writerow([
            "#", "Name", _lbl("csv_basis"), _lbl("csv_scenes_with"), _lbl("csv_scenes_without"),
            _lbl("csv_min_with"), _lbl("csv_min_without"),
            _lbl("csv_te_with"), _lbl("csv_te_without"),
            _lbl("csv_fouls_with"), _lbl("csv_fouls_without"),
            _lbl("csv_shot_with"), _lbl("csv_shot_without"),
            _lbl("csv_ga_with"), _lbl("csv_ga_without"),
            _lbl("csv_steals_with"), _lbl("csv_steals_without"),
            _lbl("csv_score_with"), _lbl("csv_score_without"),
        ])
        for row in on_off:
            wm = row.get("with_metrics") or {}
            wom = row.get("without_metrics") or {}
            writer.writerow([
                row.get("jersey_number", ""),
                row.get("name", ""),
                row.get("basis_label") or row.get("basis", ""),
                _fmt_val(row.get("with_clips")),
                _fmt_val(row.get("without_clips")),
                _fmt_val(row.get("with_minutes")),
                _fmt_val(row.get("without_minutes")),
                _fmt_val(wm.get("tech_errors_rate")),
                _fmt_val(wom.get("tech_errors_rate")),
                _fmt_val(wm.get("fouls_rate")),
                _fmt_val(wom.get("fouls_rate")),
                _fmt_val(wm.get("shot_pct")),
                _fmt_val(wom.get("shot_pct")),
                _fmt_val(wm.get("goals_against_rate")),
                _fmt_val(wom.get("goals_against_rate")),
                _fmt_val(wm.get("steals_rate")),
                _fmt_val(wom.get("steals_rate")),
                _fmt_val(wm.get("quality_score")),
                _fmt_val(wom.get("quality_score")),
            ])
        writer.writerow([])

    # Shot zones
    writer.writerow([_lbl("csv_shot_zones")])
    writer.writerow([
        _lbl("csv_zone"), _lbl("csv_saves"), _lbl("csv_goals_against"),
        _lbl("csv_goals_own"), _lbl("csv_misses"), _lbl("csv_total"), _lbl("csv_save_pct"),
    ])
    for z in range(1, 10):
        zr = (stats.get("shot_zones") or {}).get(str(z)) or {}
        writer.writerow([
            str(z),
            _fmt_val(zr.get("saves", 0)),
            _fmt_val(zr.get("goals_against", 0)),
            _fmt_val(zr.get("goals", 0)),
            _fmt_val(zr.get("misses", 0)),
            _fmt_val(zr.get("total", 0)),
            _fmt_val(zr.get("save_pct")),
        ])
    writer.writerow([])

    # Opponents
    writer.writerow([_lbl("csv_opponents")])
    writer.writerow([
        _lbl("csv_opponent"), _lbl("csv_games"), _lbl("csv_clips"),
        _lbl("csv_own_goals"), _lbl("csv_goals_against"), _lbl("csv_top_tags"), _lbl("csv_notes"),
    ])
    for o in stats.get("opponents") or []:
        tags_str = ", ".join(
            f"{translate_tag(t.get('tag', ''), norm_lang) if norm_lang != 'de' else t.get('label', t.get('tag'))} ({t.get('count', 0)})"
            for t in (o.get("top_tags") or [])
        )
        notes_str = " | ".join(o.get("notes") or [])
        writer.writerow([
            o.get("opponent", ""),
            _fmt_val(o.get("games")),
            _fmt_val(o.get("clips")),
            _fmt_val(o.get("goals")),
            _fmt_val(o.get("goals_against")),
            tags_str,
            notes_str,
        ])

    return "\ufeff" + buf.getvalue()


def export_season_csv(stats: dict[str, Any], lang: str = "de") -> str:
    """Alias for build_season_csv with explicit locale support."""
    return build_season_csv(stats, lang=lang)
