"""SQLite database layer for DAVID 1.0."""

from __future__ import annotations

import json
import logging
import os
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Generator, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("DAVID_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = DATA_DIR / "david.db"
UPLOADS_DIR = DATA_DIR / "uploads"
THUMBNAILS_DIR = DATA_DIR / "thumbnails"
EXPORTS_DIR = DATA_DIR / "exports"
TRAINING_SAMPLES_DIR = DATA_DIR / "training_samples"
SESSION_CACHE_DIR = DATA_DIR / "session_clips"
SESSION_EXPORTS_DIR = DATA_DIR / "session_exports"
BACKUPS_DIR = DATA_DIR / "backups"
LOGS_DIR = DATA_DIR / "logs"

_DB_LOGGER = logging.getLogger("david")
_AUTO_BACKUP_KEEP = 7
_MIN_AUTO_BACKUP_FREE_MB = 50.0


def ensure_dirs() -> None:
    """Ensure all required data directories exist."""
    for folder in (
        DATA_DIR,
        UPLOADS_DIR,
        THUMBNAILS_DIR,
        EXPORTS_DIR,
        TRAINING_SAMPLES_DIR,
        SESSION_CACHE_DIR,
        SESSION_EXPORTS_DIR,
        BACKUPS_DIR,
        LOGS_DIR,
    ):
        folder.mkdir(parents=True, exist_ok=True)


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def connect_db() -> sqlite3.Connection:
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), timeout=30.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


@contextmanager
def get_db() -> Generator[sqlite3.Connection, None, None]:
    conn = connect_db()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def row_to_dict(row: Optional[sqlite3.Row]) -> Optional[dict[str, Any]]:
    if row is None:
        return None
    return dict(row)


def safe_json_loads(raw: Optional[str], default: Any = None) -> Any:
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (ValueError, TypeError):
        return default


def safe_json_dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    club TEXT DEFAULT '',
    primary_color TEXT DEFAULT '#1d4ed8',
    secondary_color TEXT DEFAULT '#ffffff',
    gk_color TEXT DEFAULT '#eab308',
    learned_hsv_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    jersey_number INTEGER NOT NULL,
    position TEXT DEFAULT 'RM',
    handedness TEXT DEFAULT 'rechts',
    notes TEXT DEFAULT '',
    appearance_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS plays (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    category TEXT DEFAULT 'angriff',
    defense_type TEXT DEFAULT '6:0',
    description TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS videos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER,
    title TEXT NOT NULL,
    file_path TEXT NOT NULL,
    duration REAL DEFAULT 0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    fps REAL DEFAULT 25,
    has_audio INTEGER DEFAULT 0,
    kickoff_h1 REAL DEFAULT 0,
    kickoff_h2 REAL DEFAULT 0,
    opponent TEXT DEFAULT '',
    opponent_notes TEXT DEFAULT '',
    match_date TEXT DEFAULT '',
    last_mode TEXT DEFAULT 'full',
    last_config_json TEXT DEFAULT '{}',
    labels_json TEXT DEFAULT '[]',
    storage_status TEXT DEFAULT 'local',
    archive_path TEXT DEFAULT '',
    file_size_bytes INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS clips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    start_time REAL NOT NULL,
    end_time REAL NOT NULL,
    title TEXT DEFAULT '',
    player_id INTEGER,
    play_id INTEGER,
    tags_json TEXT DEFAULT '[]',
    defense_system TEXT DEFAULT '',
    rating TEXT DEFAULT 'neutral',
    notes TEXT DEFAULT '',
    shot_zone INTEGER,
    shot_origin TEXT DEFAULT '',
    shot_outcome TEXT DEFAULT '',
    source TEXT DEFAULT 'manual',
    ai_confidence REAL,
    raw_ocr_text TEXT DEFAULT '',
    confirmed INTEGER DEFAULT 1,
    crop_json TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL,
    FOREIGN KEY (play_id) REFERENCES plays(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS drawings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clip_id INTEGER,
    video_id INTEGER NOT NULL,
    tool TEXT NOT NULL,
    color TEXT DEFAULT '#f59e0b',
    stroke_width REAL DEFAULT 4,
    timestamp REAL NOT NULL,
    duration REAL DEFAULT 3.0,
    freeze_duration REAL DEFAULT 0.0,
    data_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS markers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    timestamp REAL NOT NULL,
    end_time REAL,
    kind TEXT NOT NULL,
    label TEXT DEFAULT '',
    confidence REAL DEFAULT 1.0,
    player_id INTEGER,
    meta_json TEXT DEFAULT '{}',
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS player_tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    track_id INTEGER NOT NULL,
    player_id INTEGER,
    raw_ocr TEXT DEFAULT '',
    predicted_number INTEGER,
    confidence REAL DEFAULT 0.0,
    team_label TEXT DEFAULT 'unknown',
    points_json TEXT DEFAULT '[]',
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS ocr_corrections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER NOT NULL,
    raw_text TEXT NOT NULL,
    corrected_number INTEGER NOT NULL,
    count INTEGER DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE(team_id, raw_text, corrected_number),
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tag_timing_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tag_key TEXT UNIQUE NOT NULL,
    avg_pre_roll REAL NOT NULL,
    avg_post_roll REAL NOT NULL,
    samples INTEGER DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mode TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_key TEXT NOT NULL,
    count INTEGER DEFAULT 1,
    last_used_at TEXT NOT NULL,
    UNIQUE(mode, entity_type, entity_key)
);

CREATE TABLE IF NOT EXISTS training_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER,
    player_id INTEGER,
    jersey_number INTEGER,
    image_path TEXT NOT NULL,
    raw_ocr TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS unknown_player_candidates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    team_id INTEGER,
    detected_number INTEGER,
    raw_ocr TEXT DEFAULT '',
    occurrences INTEGER DEFAULT 1,
    first_seen REAL DEFAULT 0.0,
    last_seen REAL DEFAULT 0.0,
    confidence REAL DEFAULT 0.0,
    sample_image_path TEXT DEFAULT '',
    preview_gif_path TEXT DEFAULT '',
    track_id INTEGER,
    jersey_color_hex TEXT DEFAULT '',
    team_color_dist REAL DEFAULT 0.0,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'added', 'mapped', 'ignored')),
    resolved_player_id INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
    FOREIGN KEY (resolved_player_id) REFERENCES players(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS player_team_memberships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    team_id INTEGER NOT NULL,
    jersey_number INTEGER NOT NULL,
    position TEXT DEFAULT '',
    role_label TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(player_id, team_id),
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS video_lineup (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    jersey_number INTEGER NOT NULL,
    team_id INTEGER,
    played INTEGER DEFAULT 1,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    UNIQUE(video_id, player_id),
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS player_stints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    player_id INTEGER NOT NULL,
    start_time REAL NOT NULL,
    end_time REAL,
    source TEXT DEFAULT 'manual',
    created_at TEXT NOT NULL,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS social_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    team_id INTEGER,
    name TEXT NOT NULL,
    aspect TEXT DEFAULT '9:16',
    framing TEXT DEFAULT 'blur_fit',
    style TEXT DEFAULT 'matchday_clean',
    primary_color TEXT DEFAULT '#1d4ed8',
    accent_color TEXT DEFAULT '#f59e0b',
    header_text TEXT DEFAULT '',
    footer_text TEXT DEFAULT '',
    instagram_handle TEXT DEFAULT '',
    cta_text TEXT DEFAULT '',
    show_player_badge INTEGER DEFAULT 1,
    show_score_banner INTEGER DEFAULT 1,
    logo_path TEXT DEFAULT '',
    intro_text TEXT DEFAULT '',
    outro_text TEXT DEFAULT '',
    music_path TEXT DEFAULT '',
    is_default INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS showcase_profiles (
    player_id INTEGER PRIMARY KEY,
    data_json TEXT DEFAULT '{}',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS showcase_projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    template_key TEXT DEFAULT 'broadcast',
    design_json TEXT DEFAULT '{}',
    items_json TEXT DEFAULT '[]',
    options_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS video_labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT DEFAULT '#3b82f6',
    is_default INTEGER DEFAULT 0,
    sort_order INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS play_signatures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    play_id INTEGER NOT NULL,
    team_id INTEGER NOT NULL,
    side TEXT DEFAULT 'own',
    opponent_name TEXT DEFAULT '',
    video_id INTEGER,
    clip_id INTEGER,
    phase TEXT NOT NULL DEFAULT 'full',
    defense_system TEXT DEFAULT '',
    duration_s REAL DEFAULT 0.0,
    dominant_side TEXT DEFAULT 'center',
    signature_json TEXT NOT NULL,
    is_negative INTEGER DEFAULT 0,
    weight REAL DEFAULT 1.0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (play_id) REFERENCES plays(id) ON DELETE CASCADE,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE SET NULL,
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS play_confusion_penalties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scope_key TEXT NOT NULL,
    suggested_play_id INTEGER NOT NULL,
    actual_play_id INTEGER NOT NULL DEFAULT 0,
    count INTEGER DEFAULT 1,
    updated_at TEXT NOT NULL,
    UNIQUE(scope_key, suggested_play_id, actual_play_id),
    FOREIGN KEY (suggested_play_id) REFERENCES plays(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_preferences (
    key TEXT PRIMARY KEY,
    value_json TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS trainer_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    share_token TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    team_id INTEGER,
    primary_video_id INTEGER,
    description TEXT DEFAULT '',
    pin_code TEXT DEFAULT '',
    render_profile TEXT DEFAULT '720p',
    burn_drawings INTEGER DEFAULT 0,
    prepared_status TEXT DEFAULT 'idle',
    prepared_at TEXT DEFAULT '',
    total_size_bytes INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
    FOREIGN KEY (primary_video_id) REFERENCES videos(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS trainer_session_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    clip_id INTEGER NOT NULL,
    sort_order INTEGER DEFAULT 0,
    coach_note TEXT DEFAULT '',
    default_speed REAL DEFAULT 1.0,
    loop_enabled INTEGER DEFAULT 0,
    show_drawings INTEGER DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (session_id) REFERENCES trainer_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS prepared_clip_cache (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    clip_id INTEGER NOT NULL,
    profile TEXT NOT NULL,
    burn_drawings INTEGER NOT NULL DEFAULT 0,
    source_signature TEXT NOT NULL,
    file_path TEXT NOT NULL,
    thumb_path TEXT DEFAULT '',
    duration REAL DEFAULT 0.0,
    width INTEGER DEFAULT 0,
    height INTEGER DEFAULT 0,
    size_bytes INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(clip_id, profile, burn_drawings),
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    kind TEXT DEFAULT 'custom',
    status TEXT DEFAULT 'open',
    team_id INTEGER,
    opponent_club TEXT DEFAULT '',
    opponent_team_level TEXT DEFAULT '',
    focus_player_id INTEGER,
    mode TEXT DEFAULT 'full',
    topic TEXT DEFAULT 'spielzuege',
    last_video_id INTEGER,
    last_timestamp REAL DEFAULT 0.0,
    next_step_note TEXT DEFAULT '',
    ui_state_json TEXT DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL,
    FOREIGN KEY (focus_player_id) REFERENCES players(id) ON DELETE SET NULL,
    FOREIGN KEY (last_video_id) REFERENCES videos(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS project_videos (
    project_id INTEGER NOT NULL,
    video_id INTEGER NOT NULL,
    sort_order INTEGER DEFAULT 0,
    added_at TEXT NOT NULL,
    PRIMARY KEY (project_id, video_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_clips (
    project_id INTEGER NOT NULL,
    clip_id INTEGER NOT NULL,
    sort_order INTEGER DEFAULT 0,
    added_at TEXT NOT NULL,
    PRIMARY KEY (project_id, clip_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS analysis_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    video_id INTEGER NOT NULL,
    scope TEXT DEFAULT 'full_index',
    target_player_ids_json TEXT DEFAULT '[]',
    target_jerseys_json TEXT DEFAULT '[]',
    own_color_hex TEXT DEFAULT '',
    opponent_color_hex TEXT DEFAULT '',
    referee_color_hex TEXT DEFAULT '',
    kit_profiles_json TEXT DEFAULT '{}',
    skip_pauses INTEGER DEFAULT 1,
    exclude_non_players INTEGER DEFAULT 1,
    cpu_profile TEXT DEFAULT 'balanced',
    status TEXT DEFAULT 'queued',
    progress_pct REAL DEFAULT 0.0,
    checkpoint_sec REAL DEFAULT 0.0,
    summary_json TEXT DEFAULT '{}',
    error TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS club_directory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    club_name TEXT NOT NULL,
    team_label TEXT DEFAULT '',
    league TEXT DEFAULT '',
    age_group TEXT DEFAULT '',
    region TEXT DEFAULT 'Region Nord (HH/SH)',
    season TEXT DEFAULT '2026/2027',
    country TEXT DEFAULT 'DE',
    is_builtin INTEGER DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(club_name, team_label, league, season)
);

CREATE INDEX IF NOT EXISTS idx_clips_video ON clips(video_id);
CREATE INDEX IF NOT EXISTS idx_club_directory_league ON club_directory(league, age_group, club_name);
CREATE INDEX IF NOT EXISTS idx_club_directory_country ON club_directory(country, league, club_name);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_project_videos_video ON project_videos(video_id);
CREATE INDEX IF NOT EXISTS idx_project_clips_clip ON project_clips(clip_id);
CREATE INDEX IF NOT EXISTS idx_analysis_queue_status ON analysis_queue(status, id);
CREATE INDEX IF NOT EXISTS idx_analysis_queue_video ON analysis_queue(video_id);
CREATE INDEX IF NOT EXISTS idx_drawings_video ON drawings(video_id);
CREATE INDEX IF NOT EXISTS idx_drawings_clip ON drawings(clip_id);
CREATE INDEX IF NOT EXISTS idx_markers_video ON markers(video_id);
CREATE INDEX IF NOT EXISTS idx_tracks_video ON player_tracks(video_id);
CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_plays_team ON plays(team_id);
CREATE INDEX IF NOT EXISTS idx_play_sig_lookup ON play_signatures(team_id, side, phase, is_negative);
CREATE INDEX IF NOT EXISTS idx_play_sig_play ON play_signatures(play_id, phase, is_negative);
CREATE INDEX IF NOT EXISTS idx_unknown_candidates_video ON unknown_player_candidates(video_id);
CREATE INDEX IF NOT EXISTS idx_ptm_player ON player_team_memberships(player_id);
CREATE INDEX IF NOT EXISTS idx_ptm_team ON player_team_memberships(team_id);
CREATE INDEX IF NOT EXISTS idx_ptm_team_number ON player_team_memberships(team_id, jersey_number);
CREATE INDEX IF NOT EXISTS idx_lineup_video ON video_lineup(video_id);
CREATE INDEX IF NOT EXISTS idx_lineup_player ON video_lineup(player_id);
CREATE INDEX IF NOT EXISTS idx_lineup_video_number ON video_lineup(video_id, jersey_number);
CREATE INDEX IF NOT EXISTS idx_stints_video ON player_stints(video_id);
CREATE INDEX IF NOT EXISTS idx_stints_player ON player_stints(player_id);
CREATE INDEX IF NOT EXISTS idx_stints_video_player ON player_stints(video_id, player_id, start_time);
CREATE INDEX IF NOT EXISTS idx_social_templates_team ON social_templates(team_id);
CREATE INDEX IF NOT EXISTS idx_trainer_sessions_token ON trainer_sessions(share_token);
CREATE INDEX IF NOT EXISTS idx_trainer_sessions_team ON trainer_sessions(team_id);
CREATE INDEX IF NOT EXISTS idx_trainer_session_items_session ON trainer_session_items(session_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_trainer_session_items_clip ON trainer_session_items(clip_id);
CREATE INDEX IF NOT EXISTS idx_prepared_clip_cache_clip ON prepared_clip_cache(clip_id, profile, burn_drawings);
"""


BUILTIN_CLUB_DIRECTORY: list[tuple[str, str, str, str, str, str]] = [
    # Regionalliga Nord mA (HRN: Hamburg / Schleswig-Holstein), Saison 2026/2027
    ("HSG Eider Harde", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Herzhorn/Kollmar/Neuendorf", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSV Kronshagen", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("VfL Lübeck-Schwartau", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Mönkeberg-Schönkirchen", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSV Bargteheide", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Walddörfer SV", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HT Norderstedt", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Rellinger TV", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Tarp/Wanderup", "mA", "Regionalliga Nord mA", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    # Regionalliga Nord mB (HRN: Hamburg / Schleswig-Holstein), Saison 2026/2027
    ("Walddörfer SV", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSV Kronshagen", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG Hamburg-Nord 1", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG Flensburg-Handewitt II", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("THW Kiel II", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Herzhorn/Kollmar/Neuendorf", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HTS/BW96 Handball", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HC Treia/Jübek", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("MTV Lübeck II", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("VfL Bad Schwartau II", "mB", "Regionalliga Nord mB", "mB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    # Regionalliga Nord wA (HRN: Hamburg / Schleswig-Holstein), Saison 2026/2027
    ("SC Alstertal-Langenhorn", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Eider Harde", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Ahrensburger TSV", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SV Henstedt-Ulzburg", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("MTV Lübeck", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSV Ellerau", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Holstein Kiel/Kronshagen", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSV Nord Harrislee", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TV Laboe", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HC Treia/Jübek", "wA", "Regionalliga Nord wA", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    # Regionalliga Nord wB (HRN: Hamburg / Schleswig-Holstein), Saison 2026/2027
    ("HSG Wagrien", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG Hamburg-Nord II", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("VfL Bad Schwartau II", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Handewitter SV II", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SV Henstedt-Ulzburg", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG HHD/AMTV Hamburg", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HT Norderstedt", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Herzhorn/Kollmar/Neuendorf", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Niendorfer TSV", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("TSC Wellingsbüttel", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HG Owschlag/Kropp/Tetenhusen (HG OKT)", "wB", "Regionalliga Nord wB", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    # JBLH / HRN Nord (Nachbarn & Quali), Saison 2026/2027
    ("THW Kiel", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG Flensburg-Handewitt", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSV Hamburg", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("MTV Lübeck", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HSG Nordau", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Bramstedter TS", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Elmshorner HT", "mA", "JBLH / HRN Nord (Nachbarn & Quali)", "mA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("SG Hamburg-Nord", "wA", "JBLH / HRN Nord (Nachbarn & Quali)", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("VfL Bad Schwartau", "wA", "JBLH / HRN Nord (Nachbarn & Quali)", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Handewitter SV", "wA", "JBLH / HRN Nord (Nachbarn & Quali)", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("Buxtehuder SV", "wA", "JBLH / HRN Nord (Nachbarn & Quali)", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("HL Buchholz 08-Rosengarten", "wA", "JBLH / HRN Nord (Nachbarn & Quali)", "wA-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("AMTV Hamburg", "wB", "JBLH / HRN Nord (Nachbarn & Quali)", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
    ("ATSV Stockelsdorf", "wB", "JBLH / HRN Nord (Nachbarn & Quali)", "wB-Jugend", "Region Nord (HH/SH)", "2026/2027"),
]

BUILTIN_PT_CLUB_DIRECTORY: list[tuple[str, str, str, str, str, str, str]] = [
    # 1. FAP Sub-20 Masc. (PO.04 / NXT 20)
    ("Sporting CP", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("FC Porto", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("SL Benfica", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ABC de Braga", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA Águas Santas", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("FC Gaia", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CF Os Belenenses / Esfera Andebol", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Feirense", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Mafra", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("GC Santo Tirso", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Póvoa AC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Arsenal da Devesa", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ADA Maia", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA Avanca", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Vitória SC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CF Sassoeiros", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Estarreja AC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("1.º de Dezembro", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Atlético Clube do Cacém", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Boa-Hora FC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("NA Samora Correia", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Almada AC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Vitória FC", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("UJ Alverca", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CDE Camões", "Sub-20 M", "FAP Sub-20 Masc. (PO.04 / NXT 20)", "Sub-20 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    # 2. FAP Sub-18 Masc. 1.ª Div. (PO.06) – Official 32-team Zona 1–4 roster 2026/2027
    ("ABC de Braga", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("AC Fafe", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("B.E.C.A.", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("AA São Mamede", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("AA Águas Santas", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("Póvoa AC", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("CA Leça (CALE)", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("CD Xico Andebol", "Zona 1", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 1 (Norte)", "2026/2027", "PT"),
    ("Académico FC", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("FC Gaia", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("IE Cister / Academia Claret", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("EFE Os Tigres", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("FC Porto", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("AC Lamego", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("EA Moimenta da Beira", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("NA Penedono", "Zona 2", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 2 (Porto/Beiras)", "2026/2027", "PT"),
    ("Alavarium", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("CD Feirense", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("NA Samora Correia", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("Sporting CP", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("CD São Bernardo", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("AA Avanca", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("Cister Sport de Alcobaça", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("Juve Lis (Juventude Lis)", "Zona 3", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 3 (Centro/Lisboa)", "2026/2027", "PT"),
    ("SL Benfica", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("Almada AC", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("Lagoa AC", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("AC Costa d'Oiro", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("CF Os Belenenses / Esfera Andebol", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("CCR Alto do Moinho", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("Clube Naval Setubalense", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    ("CSS Pinhal Frades", "Zona 4", "FAP Sub-18 Masc. 1.ª Div. (PO.06)", "Sub-18 Masc.", "Portugal – Zona 4 (Sul/Lisboa)", "2026/2027", "PT"),
    # 3. FAP Sub-18 Fem. (PO.12)
    ("SL Benfica", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Sporting CP", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Colégio de Gaia", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Almeida Garrett", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ABC de Braga", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Académico FC", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CDES Gil Eanes", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("União da Serra", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA São Pedro do Sul", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Lusitano de Vildemoinhos", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Maiastars", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Feirense", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Alavarium", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CA Baltar", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ACD Monte", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ARC Alpendorada", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CSS Pinhal Frades", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Lagoa AC", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AC Vermoim", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("B.E.C.A.", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Xico Andebol", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Colégio de Lamego (CALE)", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Madeira Andebol SAD", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Bartolomeu Perestrelo", "Sub-18 F", "FAP Sub-18 Fem. (PO.12)", "Sub-18 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    # 4. FAP Sub-16 Masc. (PO.08)
    ("FC Porto", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Sporting CP", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("SL Benfica", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ABC de Braga", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA Águas Santas", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Xico Andebol", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CF Os Belenenses / Esfera Andebol", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ADA Maia", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Póvoa AC", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CA Leça (CALE)", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AC Fafe", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Vitória SC", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AD Sanjoanense", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA Avanca", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CCR Alto do Moinho", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Arsenal da Devesa", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Passos Manuel", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Vitória FC", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Académica de Coimbra", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Juve Lis (Juventude Lis)", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("SC Espinho", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CS Marítimo", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("ACD Funchal", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("Clube União Micaelense", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Açores)", "2026/2027", "PT"),
    ("CA Rabo de Peixe", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Açores)", "2026/2027", "PT"),
    ("Clube de Vela de Tavira", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Algarve)", "2026/2027", "PT"),
    ("Andebol Clube Olhão", "Sub-16 M", "FAP Sub-16 Masc. (PO.08)", "Sub-16 Masc.", "Portugal (FAP / Algarve)", "2026/2027", "PT"),
    # 5. FAP Sub-16 Fem. (PO.13)
    ("SL Benfica", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Sporting CP", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Colégio de Gaia", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Almeida Garrett", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CDES Gil Eanes", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Alavarium", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ARC Alpendorada", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CA Baltar", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AC Fafe", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Feirense", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Rebordosa Andebol", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("SC Nun'Álvares", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Xico Andebol", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Juve Lis (Juventude Lis)", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Juventude Mar", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ADA Maia", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CA Leça (CALE)", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ABC de Braga", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AD Sanjoanense", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("São Paio de Oleiros", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Colégio dos Carvalhos", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("SIR 1.º de Maio", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA Didaxis", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CD Bartolomeu Perestrelo", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("ACD Funchal", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("Madeira Andebol SAD", "Sub-16 F", "FAP Sub-16 Fem. (PO.13)", "Sub-16 Fem.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    # 6. FAP Sub-20 Fem. & Sub-14 / Ilhas
    ("SL Benfica", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Sporting CP", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("FC Porto", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Madeira Andebol SAD", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("Colégio de Gaia", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("ABC de Braga", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("AA São Pedro do Sul", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("Alavarium", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CDES Gil Eanes", "Sub-20 F", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-20 Fem.", "Portugal (FAP)", "2026/2027", "PT"),
    ("CS Marítimo", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("CD Nacional", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("CD Bartolomeu Perestrelo", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("ACD Funchal", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Madeira)", "2026/2027", "PT"),
    ("Clube União Micaelense", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Açores)", "2026/2027", "PT"),
    ("CA Rabo de Peixe", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Açores)", "2026/2027", "PT"),
    ("Andebol Clube Olhão", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Algarve)", "2026/2027", "PT"),
    ("Clube de Vela de Tavira", "Sub-14", "FAP Sub-20 Fem. & Sub-14 / Ilhas", "Sub-14 (PO.14/PO.15)", "Portugal (FAP / Algarve)", "2026/2027", "PT"),
]

DEFAULT_TIMINGS = [
    ("tor", 5.0, 2.5),
    ("fehlwurf", 4.5, 2.0),
    ("assist", 6.0, 2.5),
    ("parade", 3.5, 2.5),
    ("gegentor", 4.5, 2.0),
    ("abpraller", 3.0, 3.0),
    ("stellungsspiel", 4.0, 2.5),
    ("siebenmeter", 3.5, 2.5),
    ("gegenstoss_einleitung", 2.5, 5.0),
    ("block_kooperation", 4.0, 2.5),
    ("spielzug", 8.0, 3.0),
    ("gegenstoss", 4.0, 4.0),
    ("abwehr", 6.0, 2.5),
    ("abwehr_stark", 5.5, 2.5),
    ("ballgewinn", 4.0, 3.5),
    ("sperre_absetzen", 5.5, 2.5),
    ("eins_gegen_eins", 5.0, 2.5),
    ("tech_fehler", 4.0, 2.0),
    ("ueberzahl", 8.0, 3.0),
    ("unterzahl", 7.0, 3.0),
    ("sieben_gegen_sechs", 9.0, 3.0),
    ("gute_aktion", 5.0, 3.0),
    ("lernmoment", 5.5, 3.0),
    ("foul", 4.0, 2.5),
    ("zwei_minuten", 4.5, 3.0),
    ("siebenmeter_rausgeholt", 4.5, 2.5),
    ("highlight", 4.0, 2.5),
    ("traumtor", 4.5, 2.5),
    ("jubel", 2.5, 3.5),
    ("team_moment", 4.0, 3.0),
    ("szene", 5.0, 3.0),
]


def _ensure_column(conn: sqlite3.Connection, table: str, column: str, definition: str) -> None:
    """Safely add a column to an existing SQLite table if missing."""
    cols = {row[1] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    if column not in cols:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _quick_check_db_file(path: Path) -> tuple[bool, str]:
    """Run PRAGMA quick_check on a SQLite database file safely."""
    conn: Optional[sqlite3.Connection] = None
    try:
        conn = sqlite3.connect(str(path), timeout=10.0)
        row = conn.execute("PRAGMA quick_check").fetchone()
        result = str(row[0]).strip() if row else ""
        return (result.lower() == "ok", result or "empty")
    except sqlite3.Error as exc:
        return (False, str(exc))
    finally:
        if conn is not None:
            try:
                conn.close()
            except sqlite3.Error:
                pass


def _backup_sqlite_file(src_path: Path, dest_path: Path) -> None:
    """WAL-safe SQLite backup via sqlite3.Connection.backup() into a temp file + os.replace."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = dest_path.parent / f"{dest_path.name}.tmp.{os.getpid()}"
    src_conn: Optional[sqlite3.Connection] = None
    dst_conn: Optional[sqlite3.Connection] = None
    try:
        src_conn = sqlite3.connect(str(src_path), timeout=30.0)
        dst_conn = sqlite3.connect(str(tmp_path), timeout=30.0)
        src_conn.backup(dst_conn)
        dst_conn.commit()
    except Exception:
        if dst_conn is not None:
            try:
                dst_conn.close()
            except sqlite3.Error:
                pass
            dst_conn = None
        if tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass
        raise
    finally:
        if src_conn is not None:
            try:
                src_conn.close()
            except sqlite3.Error:
                pass
        if dst_conn is not None:
            try:
                dst_conn.close()
            except sqlite3.Error:
                pass
    os.replace(tmp_path, dest_path)


def _rotate_auto_backups(keep: int = _AUTO_BACKUP_KEEP) -> int:
    """Keep only the newest `keep` david_auto_*.db backups."""
    removed = 0
    try:
        candidates = [p for p in BACKUPS_DIR.glob("david_auto_*.db") if p.is_file()]
        candidates.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
        for old_file in candidates[keep:]:
            try:
                old_file.unlink()
                removed += 1
            except OSError:
                pass
    except OSError:
        pass
    return removed


def _free_mb_for(path: Path) -> float:
    probe = path if path.exists() else path.parent
    while not probe.exists() and probe != probe.parent:
        probe = probe.parent
    try:
        return shutil.disk_usage(str(probe)).free / (1024.0 * 1024.0)
    except OSError:
        return 0.0


def safe_startup_db_guard() -> dict[str, Any]:
    """Verify DB health on startup, auto-restore corrupt DBs, and take daily WAL-safe backup."""
    ensure_dirs()
    result: dict[str, Any] = {
        "status": "ok",
        "quick_check": "new_db",
        "corrupt_copy": "",
        "restored_from": "",
        "auto_backup_created": "",
        "rotated_removed": 0,
    }
    if not DB_PATH.exists() or DB_PATH.stat().st_size == 0:
        return result

    ok, detail = _quick_check_db_file(DB_PATH)
    result["quick_check"] = detail

    if not ok:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        corrupt_copy = DATA_DIR / f"david.db.corrupt.{stamp}"
        try:
            shutil.copy2(str(DB_PATH), str(corrupt_copy))
            result["corrupt_copy"] = corrupt_copy.name
        except OSError as exc:
            _DB_LOGGER.critical("FEHLER: Korrupte Datenbank konnte nicht gesichert werden: %s", exc)

        msg_head = (
            f"WARNUNG: Datenbank {DB_PATH.name} war beschädigt (quick_check={detail}). "
            f"Sicherungskopie: {corrupt_copy.name}"
        )
        _DB_LOGGER.critical(msg_head)
        print(f"[DAVID DB-GUARD] {msg_head}")

        # Remove stale WAL/SHM sidecars before replacing DB file
        for sidecar_suffix in ("-wal", "-shm"):
            sidecar = Path(str(DB_PATH) + sidecar_suffix)
            if sidecar.exists():
                try:
                    sidecar_copy = DATA_DIR / f"david.db{sidecar_suffix}.corrupt.{stamp}"
                    shutil.copy2(str(sidecar), str(sidecar_copy))
                    sidecar.unlink()
                except OSError:
                    pass

        candidates = []
        if BACKUPS_DIR.exists():
            candidates = [p for p in BACKUPS_DIR.glob("*.db") if p.is_file()]
            candidates.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)

        restored = False
        for candidate in candidates:
            cand_ok, _ = _quick_check_db_file(candidate)
            if cand_ok:
                try:
                    _backup_sqlite_file(candidate, DB_PATH)
                    result["status"] = "restored"
                    result["restored_from"] = candidate.name
                    restored = True
                    notice = f"AUTO-RESTORE ERFOLGREICH: Datenbank wurde aus Backup '{candidate.name}' wiederhergestellt."
                    _DB_LOGGER.critical(notice)
                    print(f"[DAVID DB-GUARD] {notice}")
                    break
                except Exception as exc:
                    _DB_LOGGER.critical("Auto-Restore aus '%s' fehlgeschlagen: %s", candidate.name, exc)

        if not restored:
            result["status"] = "corrupt_reset"
            try:
                DB_PATH.unlink()
            except OSError:
                pass
            notice = "Kein gültiges Backup gefunden – Datenbank wird neu angelegt (alte Datei wurde als .corrupt.* gesichert)."
            _DB_LOGGER.critical(notice)
            print(f"[DAVID DB-GUARD] {notice}")
        return result

    # Healthy database -> create daily WAL-safe auto-backup if not yet present today
    today_name = f"david_auto_{datetime.now().strftime('%Y-%m-%d')}.db"
    today_path = BACKUPS_DIR / today_name
    if not today_path.exists():
        free_mb = _free_mb_for(BACKUPS_DIR)
        if free_mb < _MIN_AUTO_BACKUP_FREE_MB:
            _DB_LOGGER.warning(
                "Auto-Backup übersprungen: nur %.1f MB frei (min. %.0f MB).",
                free_mb,
                _MIN_AUTO_BACKUP_FREE_MB,
            )
        else:
            try:
                _backup_sqlite_file(DB_PATH, today_path)
                result["auto_backup_created"] = today_name
                result["rotated_removed"] = _rotate_auto_backups(_AUTO_BACKUP_KEEP)
                _DB_LOGGER.info("Tägliches Auto-Backup erstellt: %s", today_name)
            except Exception as exc:
                _DB_LOGGER.warning("Auto-Backup fehlgeschlagen: %s", exc)
    return result


def init_db() -> None:
    """Run startup DB health guard, create schema, and seed starter handball template data if empty."""
    ensure_dirs()
    safe_startup_db_guard()
    now = utc_now_iso()
    with get_db() as conn:
        conn.executescript(SCHEMA_SQL)
        # Safe migrations for existing databases created before new columns existed
        _ensure_column(conn, "videos", "opponent_notes", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "labels_json", "TEXT DEFAULT '[]'")
        _ensure_column(conn, "videos", "storage_status", "TEXT DEFAULT 'local'")
        _ensure_column(conn, "videos", "archive_path", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "file_size_bytes", "INTEGER DEFAULT 0")
        _ensure_column(conn, "videos", "camera_angle", "TEXT DEFAULT 'auto'")
        _ensure_column(conn, "videos", "court_calibration_json", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "quality_json", "TEXT DEFAULT ''")
        _ensure_column(conn, "clips", "crop_json", "TEXT DEFAULT ''")
        _ensure_column(conn, "plays", "side", "TEXT DEFAULT 'own'")
        _ensure_column(conn, "plays", "opponent_name", "TEXT DEFAULT ''")
        _ensure_column(conn, "plays", "setup_cue", "TEXT DEFAULT ''")
        _ensure_column(conn, "play_signatures", "camera_angle", "TEXT DEFAULT 'auto'")
        _ensure_column(conn, "play_signatures", "is_calibrated", "INTEGER DEFAULT 0")
        _ensure_column(conn, "unknown_player_candidates", "preview_gif_path", "TEXT DEFAULT ''")
        _ensure_column(conn, "unknown_player_candidates", "track_id", "INTEGER")
        _ensure_column(conn, "unknown_player_candidates", "jersey_color_hex", "TEXT DEFAULT ''")
        _ensure_column(conn, "unknown_player_candidates", "team_color_dist", "REAL DEFAULT 0.0")
        _ensure_column(conn, "unknown_player_candidates", "candidate_role", "TEXT DEFAULT ''")
        _ensure_column(conn, "unknown_player_candidates", "opponent_club", "TEXT DEFAULT ''")
        _ensure_column(conn, "unknown_player_candidates", "opponent_team_level", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "opponent_club", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "opponent_team_level", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "season_label", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "analysis_status", "TEXT DEFAULT 'none'")
        _ensure_column(conn, "videos", "analysis_progress_sec", "REAL DEFAULT 0.0")
        _ensure_column(conn, "videos", "analysis_scope", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "index_summary_json", "TEXT DEFAULT '{}'")
        _ensure_column(conn, "player_team_memberships", "age_group", "TEXT DEFAULT ''")
        _ensure_column(conn, "player_team_memberships", "season_label", "TEXT DEFAULT ''")
        _ensure_column(conn, "player_tracks", "jersey_color_hex", "TEXT DEFAULT ''")
        _ensure_column(conn, "player_tracks", "opponent_club", "TEXT DEFAULT ''")
        _ensure_column(conn, "player_tracks", "opponent_team_level", "TEXT DEFAULT ''")
        _ensure_column(conn, "analysis_queue", "kit_profiles_json", "TEXT DEFAULT '{}'")
        _ensure_column(conn, "videos", "home_club", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "home_team_level", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "is_neutral_scouting", "INTEGER DEFAULT 0")
        _ensure_column(conn, "videos", "scoreboard_roi_json", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "file_fingerprint", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "analysis_engine_version", "TEXT DEFAULT ''")
        _ensure_column(conn, "videos", "analyzed_modules_json", "TEXT DEFAULT '[]'")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_videos_fingerprint ON videos(file_fingerprint)")
        _ensure_column(conn, "projects", "home_club", "TEXT DEFAULT ''")
        _ensure_column(conn, "projects", "home_team_level", "TEXT DEFAULT ''")
        _ensure_column(conn, "projects", "is_neutral_scouting", "INTEGER DEFAULT 0")
        _ensure_column(conn, "club_directory", "country", "TEXT DEFAULT 'DE'")
        _ensure_column(conn, "club_directory", "primary_color", "TEXT DEFAULT ''")
        _ensure_column(conn, "club_directory", "secondary_color", "TEXT DEFAULT ''")
        _ensure_column(conn, "club_directory", "logo_path", "TEXT DEFAULT ''")
        conn.execute("UPDATE club_directory SET country = 'DE' WHERE TRIM(COALESCE(country, '')) = '' AND is_builtin = 1")

        for club_name, team_label, league, age_group, region, season in BUILTIN_CLUB_DIRECTORY:
            conn.execute(
                """
                INSERT OR IGNORE INTO club_directory
                    (club_name, team_label, league, age_group, region, season, country, is_builtin, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'DE', 1, ?)
                """,
                (club_name, team_label, league, age_group, region, season, now),
            )
        for club_name, team_label, league, age_group, region, season, country in BUILTIN_PT_CLUB_DIRECTORY:
            conn.execute(
                """
                INSERT OR IGNORE INTO club_directory
                    (club_name, team_label, league, age_group, region, season, country, is_builtin, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
                """,
                (club_name, team_label, league, age_group, region, season, country, now),
            )

        from .international_clubs import INTERNATIONAL_CLUB_DIRECTORY

        conn.executemany(
            """
            INSERT OR IGNORE INTO club_directory
                (club_name, team_label, league, age_group, region, season, country, primary_color, secondary_color, is_builtin, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            [(*row, now) for row in INTERNATIONAL_CLUB_DIRECTORY],
        )

        for tag_key, pre_roll, post_roll in DEFAULT_TIMINGS:
            conn.execute(
                """
                INSERT OR IGNORE INTO tag_timing_stats
                    (tag_key, avg_pre_roll, avg_post_roll, samples, updated_at)
                VALUES (?, ?, ?, 0, ?)
                """,
                (tag_key, pre_roll, post_roll, now),
            )

        team_count = conn.execute("SELECT COUNT(*) FROM teams").fetchone()[0]
        if team_count == 0:
            cur = conn.execute(
                """
                INSERT INTO teams
                    (name, club, primary_color, secondary_color, gk_color, learned_hsv_json, created_at)
                VALUES (?, ?, ?, ?, ?, '{}', ?)
                """,
                ("Meine Mannschaft (Vorlage)", "Vereinsname hier ändern", "#1d4ed8", "#ffffff", "#eab308", now),
            )
            team_id = cur.lastrowid

            starter_players = [
                ("Lukas Weber", 1, "TW", "rechts", "Stammtorwart"),
                ("Jonas Klein", 12, "TW", "rechts", "Torwart"),
                ("Max Richter", 4, "LA", "rechts", "Außen links"),
                ("Tim Hoffmann", 7, "RL", "rechts", "Rückraum links"),
                ("Leon Schäfer", 10, "RM", "rechts", "Spielmacher"),
                ("Paul Neumann", 14, "RR", "links", "Rückraum rechts"),
                ("Felix Braun", 18, "RA", "links", "Außen rechts"),
                ("Moritz Becker", 22, "KM", "rechts", "Kreisläufer"),
            ]
            for name, number, pos, hand, notes in starter_players:
                conn.execute(
                    """
                    INSERT INTO players
                        (team_id, name, jersey_number, position, handedness, notes, appearance_json, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, '{}', ?)
                    """,
                    (team_id, name, number, pos, hand, notes, now),
                )

            starter_plays = [
                ("Kreuzung RL–RM", "angriff", "6:0", "Auftaktbewegung mit Kreuzung im Rückraum"),
                ("Übergang Außen", "angriff", "6:0", "Einlaufen von LA oder RA an den Kreis"),
                ("Sperre-Absetzen Kreis", "angriff", "6:0", "Kombination Rückraum mit Kreisläufer"),
                ("7 gegen 6", "ueberzahl", "6:0", "Angriff ohne Torwart mit zweitem Kreis"),
                ("1. Welle Gegenstoß", "gegenstoss", "offen", "Schneller Tempogegenstoß direkt nach Ballgewinn"),
                ("2. Welle Schnelle Mitte", "gegenstoss", "6:0", "Schneller Anwurf mit Druck auf die Rückwärtsbewegung"),
            ]
            for name, cat, def_type, desc in starter_plays:
                conn.execute(
                    """
                    INSERT INTO plays
                        (team_id, name, category, defense_type, description, created_at)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (team_id, name, cat, def_type, desc, now),
                )

        # Backfill/migrate all existing players into player_team_memberships
        conn.execute(
            """
            INSERT OR IGNORE INTO player_team_memberships
                (player_id, team_id, jersey_number, position, role_label, created_at)
            SELECT id, team_id, jersey_number, COALESCE(position, ''), 'Stammteam', COALESCE(NULLIF(created_at, ''), ?)
            FROM players
            """,
            (now,),
        )

        # Seed starter reusable Instagram / Promo-Reel templates if empty
        tpl_count = conn.execute("SELECT COUNT(*) FROM social_templates").fetchone()[0]
        if tpl_count == 0:
            starter_templates = [
                (
                    None,
                    "Matchday Highlights (9:16)",
                    "9:16",
                    "blur_fit",
                    "matchday_clean",
                    "#1d4ed8",
                    "#f59e0b",
                    "MATCHDAY HIGHLIGHTS",
                    "",
                    "",
                    "Nächstes Heimspiel – sei dabei!",
                    1,
                    1,
                    1,
                    now,
                    now,
                ),
                (
                    None,
                    "Spieler-Fokus Reel (9:16)",
                    "9:16",
                    "focus_crop",
                    "neon_energy",
                    "#0f172a",
                    "#06b6d4",
                    "PLAYER SPOTLIGHT",
                    "",
                    "",
                    "Folge unserem Team!",
                    1,
                    1,
                    0,
                    now,
                    now,
                ),
            ]
            for row in starter_templates:
                conn.execute(
                    """
                    INSERT INTO social_templates
                        (team_id, name, aspect, framing, style, primary_color, accent_color,
                         header_text, footer_text, instagram_handle, cta_text,
                         show_player_badge, show_score_banner, is_default, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    row,
                )

        # Seed starter reusable video labels (including HTN and WSV as requested)
        lbl_count = conn.execute("SELECT COUNT(*) FROM video_labels").fetchone()[0]
        if lbl_count == 0:
            starter_labels = [
                ("HTN", "#2563eb", 0, 1),
                ("WSV", "#0d9488", 0, 2),
                ("Heimspiel", "#16a34a", 0, 3),
                ("Auswärts", "#f59e0b", 0, 4),
                ("Training", "#8b5cf6", 0, 5),
                ("Turnier", "#ec4899", 0, 6),
            ]
            for name, color, is_default, sort_order in starter_labels:
                conn.execute(
                    """
                    INSERT OR IGNORE INTO video_labels (name, color, is_default, sort_order, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (name, color, is_default, sort_order, now),
                )
