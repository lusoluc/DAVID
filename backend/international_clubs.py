"""International Handball Club Directory (15 countries) & local logo manager for DAVID 1.0.

All built-in clubs render crisp, copyright-safe vector shield crests using curated club colors.
Users may optionally upload their own PNG/JPG/SVG/WEBP logos, import a local logo folder,
or trigger a local-only Wikipedia/Wikimedia fetch for an individual club (nothing trademarked
is ever bundled in the public repository).
"""

from __future__ import annotations

import hashlib
import html
import json
import logging
import os
import re
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Optional, Tuple

_LOGGER = logging.getLogger("david")

MAX_LOGO_BYTES = 3 * 1024 * 1024  # 3 MB
ALLOWED_LOGO_EXTS = (".png", ".jpg", ".jpeg", ".svg", ".webp")
MIME_BY_EXT = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".webp": "image/webp",
}

COUNTRY_META: list[dict[str, str]] = [
    {"code": "DE", "flag": "🇩🇪", "name": "Deutschland", "wiki": "de"},
    {"code": "PT", "flag": "🇵🇹", "name": "Portugal", "wiki": "pt"},
    {"code": "ES", "flag": "🇪🇸", "name": "Spanien", "wiki": "es"},
    {"code": "FR", "flag": "🇫🇷", "name": "Frankreich", "wiki": "fr"},
    {"code": "BE", "flag": "🇧🇪", "name": "Belgien", "wiki": "nl"},
    {"code": "NL", "flag": "🇳🇱", "name": "Niederlande", "wiki": "nl"},
    {"code": "CH", "flag": "🇨🇭", "name": "Schweiz", "wiki": "de"},
    {"code": "AT", "flag": "🇦🇹", "name": "Österreich", "wiki": "de"},
    {"code": "DK", "flag": "🇩🇰", "name": "Dänemark", "wiki": "da"},
    {"code": "SE", "flag": "🇸🇪", "name": "Schweden", "wiki": "sv"},
    {"code": "NO", "flag": "🇳🇴", "name": "Norwegen", "wiki": "no"},
    {"code": "FI", "flag": "🇫🇮", "name": "Finnland", "wiki": "fi"},
    {"code": "PL", "flag": "🇵🇱", "name": "Polen", "wiki": "pl"},
    {"code": "IT", "flag": "🇮🇹", "name": "Italien", "wiki": "it"},
    {"code": "BR", "flag": "🇧🇷", "name": "Brasilien", "wiki": "pt"},
    {"code": "CUSTOM", "flag": "🌍", "name": "Eigene", "wiki": "en"},
]

COUNTRY_META_MAP: dict[str, dict[str, str]] = {c["code"]: c for c in COUNTRY_META}

_FALLBACK_PALETTES: list[Tuple[str, str]] = [
    ("#1d4ed8", "#ffffff"),
    ("#b91c1c", "#facc15"),
    ("#15803d", "#ffffff"),
    ("#111827", "#d4a359"),
    ("#7e22ce", "#ffffff"),
    ("#c2410c", "#ffffff"),
    ("#0f766e", "#f8fafc"),
    ("#be123c", "#ffffff"),
    ("#0369a1", "#facc15"),
    ("#374151", "#e5e7eb"),
]


def _make_entries(
    country: str,
    league: str,
    age_group: str,
    region: str,
    season: str,
    clubs: list[Tuple[str, str, str]],
) -> list[Tuple[str, str, str, str, str, str, str, str, str]]:
    """Expand (club_name, primary_hex, secondary_hex) into full DB tuple."""
    return [
        (name, "", league, age_group, region, season, country, p_col, s_col)
        for name, p_col, s_col in clubs
    ]


# Format: (club_name, team_label, league, age_group, region, season, country, primary_color, secondary_color)
INTERNATIONAL_CLUB_DIRECTORY: list[Tuple[str, str, str, str, str, str, str, str, str]] = []

# --- DE: DAIKIN HBL (18), 2. HBL (18), HBF Frauen (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DE", "DAIKIN HBL", "Herren", "Bundesliga", "2026/2027", [
    ("THW Kiel", "#111827", "#ffffff"),
    ("SG Flensburg-Handewitt", "#003a70", "#d4001c"),
    ("SC Magdeburg", "#006633", "#e30613"),
    ("Füchse Berlin", "#16a34a", "#111827"),
    ("Rhein-Neckar Löwen", "#facc15", "#002b5c"),
    ("MT Melsungen", "#dc2626", "#ffffff"),
    ("TSV Hannover-Burgdorf", "#15803d", "#ffffff"),
    ("HSV Hamburg", "#004b93", "#e30613"),
    ("SG BBM Bietigheim", "#004684", "#f97316"),
    ("TBV Lemgo Lippe", "#0055a4", "#ffffff"),
    ("Frisch Auf! Göppingen", "#15803d", "#facc15"),
    ("SC DHfK Leipzig", "#006d44", "#ffffff"),
    ("VfL Gummersbach", "#004b93", "#ffffff"),
    ("HC Erlangen", "#003366", "#dc2626"),
    ("ThSV Eisenach", "#004691", "#ffffff"),
    ("HSG Wetzlar", "#16a34a", "#ffffff"),
    ("TVB Stuttgart", "#004b93", "#ffffff"),
    ("1. VfL Potsdam", "#004b87", "#e30613"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DE", "2. HBL", "Herren", "2. Bundesliga", "2026/2027", [
    ("HBW Balingen-Weilstetten", "#dc2626", "#ffffff"),
    ("Bergischer HC", "#004691", "#ffffff"),
    ("GWD Minden", "#16a34a", "#ffffff"),
    ("ASV Hamm-Westfalen", "#dc2626", "#111827"),
    ("TUSEM Essen", "#dc2626", "#ffffff"),
    ("TSV Bayer Dormagen", "#003a70", "#e30613"),
    ("HC Elbflorenz Dresden", "#f97316", "#111827"),
    ("Eulen Ludwigshafen", "#dc2626", "#111827"),
    ("VfL Lübeck-Schwartau", "#004691", "#ffffff"),
    ("TV Großwallstadt", "#004b93", "#ffffff"),
    ("SG BBM Bietigheim II", "#004684", "#f97316"),
    ("TuS N-Lübbecke", "#111827", "#dc2626"),
    ("VfL Eintracht Hagen", "#facc15", "#15803d"),
    ("HSC 2000 Coburg", "#111827", "#facc15"),
    ("TV Hüttenberg", "#004b93", "#ffffff"),
    ("DJK Rimpar Wölfe", "#16a34a", "#ffffff"),
    ("Dessau-Roßlauer HV", "#004b93", "#ffffff"),
    ("TuS Ferndorf", "#dc2626", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DE", "Handball Bundesliga Frauen (HBF)", "Damen", "Bundesliga", "2026/2027", [
    ("HB Ludwigsburg", "#004684", "#f97316"),
    ("Borussia Dortmund", "#facc15", "#111827"),
    ("Thüringer HC", "#dc2626", "#111827"),
    ("HSG Blomberg-Lippe", "#004b93", "#facc15"),
    ("HSG Bensheim/Auerbach", "#dc2626", "#ffffff"),
    ("VfL Oldenburg", "#15803d", "#ffffff"),
    ("TuS Metzingen", "#ec4899", "#111827"),
    ("Buxtehuder SV", "#facc15", "#004b93"),
    ("Neckarsulmer SU", "#004b93", "#ffffff"),
    ("Bayer 04 Leverkusen", "#e30613", "#111827"),
    ("BSV Sachsen Zwickau", "#16a34a", "#ffffff"),
    ("Frisch Auf Göppingen Frauen", "#15803d", "#facc15"),
    ("HSG Bad Wildungen", "#111827", "#dc2626"),
    ("HSV Solingen-Gräfrath", "#1d4ed8", "#ffffff"),
])

# --- PT: Andebol 1 (12) & 1.ª Divisão Feminina (12) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("PT", "Campeonato Placard Andebol 1", "Seniores Masc.", "Portugal", "2026/2027", [
    ("Sporting CP", "#008057", "#ffffff"),
    ("FC Porto", "#00448c", "#ffffff"),
    ("SL Benfica", "#e30613", "#ffffff"),
    ("ABC Braga", "#facc15", "#111827"),
    ("CF Os Belenenses", "#004b93", "#ffffff"),
    ("AA Águas Santas", "#006633", "#ffffff"),
    ("CS Marítimo", "#008057", "#dc2626"),
    ("Vitória SC", "#111827", "#ffffff"),
    ("FC Gaia", "#dc2626", "#111827"),
    ("AD Sanjoanense", "#111827", "#ffffff"),
    ("Póvoa AC", "#004b93", "#facc15"),
    ("Artística de Avanca", "#004691", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("PT", "1.ª Divisão Feminina (FAP)", "Seniores Fem.", "Portugal", "2026/2027", [
    ("SL Benfica", "#e30613", "#ffffff"),
    ("Madeira SAD", "#facc15", "#004b93"),
    ("Colégio de Gaia", "#1d4ed8", "#ffffff"),
    ("ADA São Pedro do Sul", "#15803d", "#ffffff"),
    ("Alavarium AC", "#111827", "#dc2626"),
    ("CS Marítimo", "#008057", "#dc2626"),
    ("ABC Braga", "#facc15", "#111827"),
    ("CJ Almeida Garrett", "#004b93", "#ffffff"),
    ("ARC Alpendorada", "#dc2626", "#ffffff"),
    ("Maiastars", "#003366", "#facc15"),
    ("Gil Eanes", "#004691", "#ffffff"),
    ("Assomada", "#16a34a", "#facc15"),
])

# --- ES: ASOBAL (16), División de Honor Plata (16), Guerreras Iberdrola (14), Oro/Juvenil (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("ES", "Liga Plenitude ASOBAL", "Senior Masc.", "España", "2026/2027", [
    ("FC Barcelona", "#004d98", "#a50044"),
    ("Bidasoa Irún", "#facc15", "#003a70"),
    ("Fraikin BM Granollers", "#004691", "#ffffff"),
    ("BM Logroño La Rioja", "#800020", "#ffffff"),
    ("ABANCA Ademar León", "#ffffff", "#004b93"),
    ("Bathco BM Torrelavega", "#f97316", "#111827"),
    ("Recoletas Atlético Valladolid", "#004b93", "#ffffff"),
    ("BM Benidorm", "#004b93", "#facc15"),
    ("Frigoríficos del Morrazo", "#004691", "#ffffff"),
    ("BM Cuenca", "#111827", "#ffffff"),
    ("Helvetia Anaitasuna", "#15803d", "#ffffff"),
    ("BM Nava", "#dc2626", "#ffffff"),
    ("Angel Ximénez Puente Genil", "#dc2626", "#004691"),
    ("BM Huesca", "#dc2626", "#004b93"),
    ("BM Villa de Aranda", "#facc15", "#111827"),
    ("BM Guadalajara", "#7e22ce", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("ES", "División de Honor Plata", "Senior Masc.", "España", "2026/2027", [
    ("BM Puerto Sagunto", "#dc2626", "#ffffff"),
    ("BM Sinfín", "#004b93", "#111827"),
    ("BM Burgos", "#dc2626", "#111827"),
    ("BM Cisne", "#ffffff", "#004691"),
    ("BM Alcobendas", "#dc2626", "#15803d"),
    ("BM Caserío Ciudad Real", "#facc15", "#004691"),
    ("BM Málaga", "#004b93", "#ffffff"),
    ("UD Ibiza HC Eivissa", "#004b93", "#ffffff"),
    ("BM Antequera", "#15803d", "#ffffff"),
    ("BM Zaragoza", "#1d4ed8", "#ffffff"),
    ("BM Zamora", "#7e22ce", "#ffffff"),
    ("BM Valinox Novás", "#dc2626", "#111827"),
    ("Barça Atlètic", "#004d98", "#a50044"),
    ("BM Triana", "#15803d", "#ffffff"),
    ("BM Agustinos Alicante", "#dc2626", "#004691"),
    ("BM Lanzarote", "#facc15", "#004691"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("ES", "Liga Guerreras Iberdrola", "Senior Fem.", "España", "2026/2027", [
    ("Super Amara Bera Bera", "#004b93", "#facc15"),
    ("Atticgo BM Elche", "#15803d", "#ffffff"),
    ("Costa del Sol Málaga", "#1d4ed8", "#111827"),
    ("Rocasa Gran Canaria", "#004691", "#facc15"),
    ("Mecalia Atlético Guardés", "#004b93", "#facc15"),
    ("KH-7 BM Granollers", "#004691", "#ffffff"),
    ("Replasa Beti-Onak", "#15803d", "#ffffff"),
    ("Conservas Orbe Rubensa Porriño", "#dc2626", "#111827"),
    ("Caja Rural Aula Valladolid", "#004b93", "#f97316"),
    ("BM La Calzada Gijón", "#dc2626", "#111827"),
    ("Elda Prestigio", "#004691", "#dc2626"),
    ("CB Morvedre", "#004b93", "#f97316"),
    ("Grafometal La Rioja", "#dc2626", "#ffffff"),
    ("Zuazo Femenino", "#111827", "#dc2626"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("ES", "División de Honor Oro / Juvenil ES", "Juvenil / Oro", "España", "2026/2027", [
    ("BM Bolaños", "#15803d", "#ffffff"),
    ("BM Ikasa Madrid", "#004b93", "#facc15"),
    ("BM Pozuelo", "#dc2626", "#111827"),
    ("Zonzamas Plus Car Lanzarote", "#dc2626", "#ffffff"),
    ("Cicar Lanzarote", "#facc15", "#004691"),
    ("BM Errece Almassora", "#1d4ed8", "#ffffff"),
    ("BM Roquetas", "#dc2626", "#004691"),
    ("BM Pereda", "#facc15", "#111827"),
    ("BM Adesal Córdoba", "#15803d", "#ffffff"),
    ("BM Sant Quirze", "#dc2626", "#ffffff"),
    ("BM Ikasa Boadilla", "#004b93", "#ffffff"),
    ("BM Leganés", "#1d4ed8", "#ffffff"),
    ("BM Mislata", "#dc2626", "#111827"),
    ("BM Dominicos Zaragoza", "#111827", "#ffffff"),
])

# --- FR: StarLigue (16), ProLigue (16), Butagaz Énergie (14), D2F (12) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FR", "Liqui Moly StarLigue", "Seniors Masc.", "France", "2026/2027", [
    ("Paris Saint-Germain Handball", "#004170", "#da291c"),
    ("HBC Nantes", "#512888", "#facc15"),
    ("Montpellier Handball", "#0055a4", "#ffffff"),
    ("Fenix Toulouse", "#0072ce", "#111827"),
    ("Limoges Handball", "#004691", "#facc15"),
    ("USAM Nîmes Gard", "#15803d", "#ffffff"),
    ("Chambéry Savoie Mont Blanc", "#facc15", "#111827"),
    ("Saint-Raphaël Var", "#004691", "#ffffff"),
    ("PAUC Handball", "#004b93", "#facc15"),
    ("Dunkerque HGL", "#004b93", "#ffffff"),
    ("Cesson-Rennes MHB", "#111827", "#dc2626"),
    ("US Créteil", "#004b93", "#ffffff"),
    ("Chartres MHB", "#004691", "#facc15"),
    ("US Ivry", "#dc2626", "#111827"),
    ("Istres Provence", "#7e22ce", "#ffffff"),
    ("Tremblay Handball", "#facc15", "#004691"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FR", "ProLigue (D2 Masc.)", "Seniors Masc.", "France", "2026/2027", [
    ("Saran Loiret", "#004b93", "#facc15"),
    ("Dijon Métropole Handball", "#1d4ed8", "#facc15"),
    ("Pontault-Combault", "#facc15", "#004691"),
    ("Selestat Alsace", "#7e22ce", "#ffffff"),
    ("Nancy Handball", "#dc2626", "#ffffff"),
    ("Billère Handball", "#004b93", "#ffffff"),
    ("Caen Handball", "#dc2626", "#111827"),
    ("Frontignan Thau", "#111827", "#facc15"),
    ("Massy Essonne", "#dc2626", "#111827"),
    ("Cherbourg Manche", "#7e22ce", "#ffffff"),
    ("Valence Handball", "#dc2626", "#ffffff"),
    ("Angers SCO Handball", "#111827", "#ffffff"),
    ("Besançon Grand Besançon", "#dc2626", "#111827"),
    ("Sarrebourg Moselle", "#004b93", "#facc15"),
    ("Courbevoie Handball", "#004691", "#f97316"),
    ("Villeurbanne HA", "#111827", "#dc2626"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FR", "Ligue Butagaz Énergie", "Seniors Fem.", "France", "2026/2027", [
    ("Metz Handball", "#facc15", "#004691"),
    ("Brest Bretagne Handball", "#111827", "#ffffff"),
    ("Neptunes de Nantes", "#004b93", "#ec4899"),
    ("JDA Bourgogne Dijon", "#dc2626", "#004691"),
    ("Paris 92", "#ec4899", "#111827"),
    ("ES Besançon Féminin", "#dc2626", "#111827"),
    ("OGC Nice Côte d'Azur", "#dc2626", "#111827"),
    ("Chambray Touraine", "#004691", "#facc15"),
    ("Toulon Métropole Var", "#facc15", "#111827"),
    ("Plan-de-Cuques", "#15803d", "#ffffff"),
    ("Saint-Amand Handball", "#004b93", "#dc2626"),
    ("Merignac Handball", "#dc2626", "#004b93"),
    ("Achenheim Truchtersheim", "#004b93", "#facc15"),
    ("Stella Saint-Maur", "#004b93", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FR", "D2 Féminine", "Seniors Fem.", "France", "2026/2027", [
    ("Sambre Avesnois", "#dc2626", "#111827"),
    ("Le Havre AC Handball", "#004691", "#60a5fa"),
    ("Bouillargues Handball", "#004b93", "#facc15"),
    ("Celles-sur-Belle", "#004b93", "#f97316"),
    ("Clermont Auvergne", "#dc2626", "#004b93"),
    ("Palente Besançon", "#15803d", "#ffffff"),
    ("Noisy-le-Grand", "#dc2626", "#111827"),
    ("Pessac Handball", "#7e22ce", "#ffffff"),
    ("Vaulx-en-Velin", "#004b93", "#facc15"),
    ("Bègles Handball", "#dc2626", "#ffffff"),
    ("Lomme Lille", "#1d4ed8", "#ffffff"),
    ("Bourg-de-Péage", "#004691", "#facc15"),
])

# --- BE: Super Handball League BE (6), 1e Nationale Heren (12), Dames (10) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("BE", "Super Handball League (BE)", "Heren", "België/Belgique", "2026/2027", [
    ("Hubo Handbal", "#dc2626", "#111827"),
    ("Achilles Bocholt", "#15803d", "#ffffff"),
    ("Sporting Pelt", "#dc2626", "#ffffff"),
    ("KTSV Eupen", "#111827", "#facc15"),
    ("HC Visé BM", "#004b93", "#facc15"),
    ("Houthalen HC", "#dc2626", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("BE", "1e Nationale Heren (BE)", "Heren", "België/Belgique", "2026/2027", [
    ("Sasja HC Antwerpen", "#004691", "#facc15"),
    ("HC AtomiX Haacht", "#111827", "#dc2626"),
    ("KV Sasja", "#004b93", "#ffffff"),
    ("HBC Izegem", "#dc2626", "#111827"),
    ("HC Eynatten-Raeren", "#15803d", "#ffffff"),
    ("Estudiantes Tournai", "#dc2626", "#004b93"),
    ("Handbal Sint-Truiden", "#facc15", "#004b93"),
    ("RHC Grâce-Hollogne", "#004b93", "#ffffff"),
    ("HC Kraainem", "#15803d", "#ffffff"),
    ("Apolloon Kortrijk", "#dc2626", "#ffffff"),
    ("Union Beynoise", "#004691", "#ffffff"),
    ("Elita Lebbeke", "#111827", "#facc15"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("BE", "1e Nationale Dames (BE)", "Dames", "België/Belgique", "2026/2027", [
    ("HB Sint-Truiden", "#facc15", "#004b93"),
    ("KTSV Eupen Dames", "#111827", "#facc15"),
    ("Hubo Handbal Dames", "#dc2626", "#111827"),
    ("Fémina Visé", "#004b93", "#facc15"),
    ("HC Sprimont", "#004b93", "#ffffff"),
    ("Uilenspiegel Wilrijk", "#facc15", "#111827"),
    ("DHC Overpelt", "#15803d", "#ffffff"),
    ("DHT Middelkerke", "#004691", "#facc15"),
    ("Brasschaat HC", "#dc2626", "#ffffff"),
    ("Waqwa Dames", "#7e22ce", "#ffffff"),
])

# --- NL: Super Handball League NL (8), Eredivisie Heren (14), Eredivisie Dames (12) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NL", "Super Handball League (NL)", "Heren", "Nederland", "2026/2027", [
    ("KEMBIT-Lions", "#facc15", "#004691"),
    ("Green Park Aalsmeer", "#15803d", "#111827"),
    ("KRAS/Volendam", "#f97316", "#111827"),
    ("Bevo HC", "#facc15", "#111827"),
    ("JD Techniek Hurry-Up", "#f97316", "#004691"),
    ("RED-RAG Tachos", "#dc2626", "#111827"),
    ("Aalsmeer 2", "#15803d", "#ffffff"),
    ("HV Houten", "#facc15", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NL", "Eredivisie Heren (NL)", "Heren", "Nederland", "2026/2027", [
    ("Quintus", "#15803d", "#111827"),
    ("Hellas Den Haag", "#dc2626", "#ffffff"),
    ("BFC Beek", "#004b93", "#ffffff"),
    ("WHC/Hercules", "#facc15", "#004691"),
    ("E&O Emmen", "#dc2626", "#ffffff"),
    ("DFS Arnhem", "#004691", "#f97316"),
    ("Feyenoord Handbal", "#dc2626", "#111827"),
    ("Aalsmeer HS1", "#15803d", "#ffffff"),
    ("PSV Handbal", "#dc2626", "#ffffff"),
    ("Havas Almere", "#004b93", "#facc15"),
    ("Rapiditas Weert", "#f97316", "#111827"),
    ("Aristoteles Amsterdam", "#004691", "#dc2626"),
    ("Dynamo Handbal", "#1d4ed8", "#ffffff"),
    ("Watersley R+D", "#111827", "#d4a359"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NL", "Eredivisie Dames (NL)", "Dames", "Nederland", "2026/2027", [
    ("JuRo Unirek VZV", "#f97316", "#111827"),
    ("Cabooter Fortes Venlo", "#004b93", "#facc15"),
    ("VOC Amsterdam", "#15803d", "#111827"),
    ("Westfriesland SEW", "#004691", "#ffffff"),
    ("Virto/Quintus", "#15803d", "#ffffff"),
    ("Garage Kil/Volendam", "#f97316", "#111827"),
    ("Vlug en Lenig", "#facc15", "#004691"),
    ("Kwiek Raalte", "#dc2626", "#111827"),
    ("DSVD Deurningen", "#004b93", "#ffffff"),
    ("PCA/Kwiek", "#dc2626", "#ffffff"),
    ("MHV '81", "#004691", "#facc15"),
    ("BFC Dames", "#1d4ed8", "#ffffff"),
])

# --- CH: QHL (10), NLB (14), SPL1 Frauen (10) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("CH", "Quickline Handball League (QHL)", "Männer", "Schweiz", "2026/2027", [
    ("Kadetten Schaffhausen", "#f97316", "#111827"),
    ("HC Kriens-Luzern", "#004b93", "#ffffff"),
    ("Pfadi Winterthur", "#dc2626", "#111827"),
    ("BSV Bern", "#dc2626", "#ffffff"),
    ("HSC Suhr Aarau", "#15803d", "#ffffff"),
    ("GC Amicitia Zürich", "#004691", "#ffffff"),
    ("TSV St. Otmar St. Gallen", "#facc15", "#111827"),
    ("Wacker Thun", "#15803d", "#111827"),
    ("RTV 1879 Basel", "#111827", "#dc2626"),
    ("HSC Kreuzlingen", "#004b93", "#facc15"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("CH", "NLB Männer (CH)", "Männer", "Schweiz", "2026/2027", [
    ("TV Endingen", "#dc2626", "#ffffff"),
    ("HC Wädenswil/Horgen", "#004b93", "#ffffff"),
    ("STV Baden", "#004691", "#facc15"),
    ("SG Yellow/Pfadi Espoirs", "#facc15", "#dc2626"),
    ("SG TV Solothurn", "#dc2626", "#111827"),
    ("TV Birsfelden", "#15803d", "#ffffff"),
    ("CS Chênois Genève", "#dc2626", "#ffffff"),
    ("TV Möhlin", "#004b93", "#ffffff"),
    ("HSG Siggenthal", "#004691", "#f97316"),
    ("HC Stans", "#1d4ed8", "#ffffff"),
    ("SG Handball Birseck", "#15803d", "#facc15"),
    ("TV Steffisburg", "#dc2626", "#111827"),
    ("Handball Stäfa", "#facc15", "#111827"),
    ("BSV Future Bern", "#dc2626", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("CH", "SPAR Premium League 1 (SPL1)", "Frauen", "Schweiz", "2026/2027", [
    ("LC Brühl Handball", "#15803d", "#ffffff"),
    ("LK Zug", "#004b93", "#ffffff"),
    ("Spono Eagles", "#111827", "#facc15"),
    ("GC Amicitia Zürich Frauen", "#004691", "#ffffff"),
    ("DHB Rotweiss Thun", "#dc2626", "#ffffff"),
    ("HSC Kreuzlingen Frauen", "#004b93", "#facc15"),
    ("Yellow Winterthur", "#facc15", "#111827"),
    ("HV Herzogenbuchsee", "#dc2626", "#111827"),
    ("HSG Aargau Ost", "#004691", "#f97316"),
    ("BSV Stans Frauen", "#1d4ed8", "#ffffff"),
])

# --- AT: HLA MEISTERLIGA (12), HLA CHALLENGE (12), WHA MEISTERLIGA (10) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("AT", "HLA MEISTERLIGA", "Männer", "Österreich", "2026/2027", [
    ("FIVERS WAT Margareten", "#111827", "#dc2626"),
    ("ALPLA HC Hard", "#dc2626", "#ffffff"),
    ("HC LINZ AG", "#004b93", "#dc2626"),
    ("Förthof UHK Krems", "#facc15", "#dc2626"),
    ("Bregenz Handball", "#facc15", "#111827"),
    ("Sparkasse Schwaz Handball Tirol", "#004691", "#dc2626"),
    ("HSG Holding Graz", "#111827", "#facc15"),
    ("Roomz JAGS Vöslau", "#f97316", "#111827"),
    ("SC kelag Ferlach", "#004b93", "#ffffff"),
    ("BT Füchse", "#dc2626", "#15803d"),
    ("HSG XeNTiS Bärnbach/Köflach", "#dc2626", "#111827"),
    ("HC West Wien", "#15803d", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("AT", "HLA CHALLENGE", "Männer", "Österreich", "2026/2027", [
    ("UHC Speed Connect Hollabrunn", "#dc2626", "#111827"),
    ("Brixton Fire Krems", "#facc15", "#dc2626"),
    ("Sportunion Leoben", "#15803d", "#ffffff"),
    ("MADx WAT Atzgersdorf", "#004b93", "#facc15"),
    ("HC Fivers II", "#111827", "#dc2626"),
    ("Koppensteiner WAT Fünfhaus", "#004691", "#ffffff"),
    ("Union St. Pölten", "#004b93", "#facc15"),
    ("UHC Tulln", "#dc2626", "#ffffff"),
    ("Handball Lustenau", "#004691", "#ffffff"),
    ("Spiders Wels", "#111827", "#dc2626"),
    ("HIB Grossschädl Stahl Graz", "#15803d", "#111827"),
    ("UHC Salzburg", "#7e22ce", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("AT", "WHA MEISTERLIGA", "Frauen", "Österreich", "2026/2027", [
    ("Hypo Niederösterreich", "#004b93", "#facc15"),
    ("MGA Fivers", "#111827", "#dc2626"),
    ("WAT Atzgersdorf", "#004b93", "#facc15"),
    ("ROOMZ HOTELS ZV Handball", "#15803d", "#ffffff"),
    ("BT Füchse Style Your Smile", "#dc2626", "#15803d"),
    ("UHC Gartenstadt Tulln", "#dc2626", "#ffffff"),
    ("SSV Dornbirn Schoren", "#004691", "#ffffff"),
    ("Union Korneuburg", "#004b93", "#dc2626"),
    ("HIB Murpiraten Graz", "#111827", "#facc15"),
    ("HC Sparkasse BW Feldkirch", "#004691", "#facc15"),
])

# --- DK: Herreligaen (14), 1. Division Herrer (14), Kvindeligaen (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DK", "Herreligaen (DK)", "Herrer", "Danmark", "2026/2027", [
    ("Aalborg Håndbold", "#dc2626", "#111827"),
    ("GOG", "#facc15", "#dc2626"),
    ("Bjerringbro-Silkeborg", "#dc2626", "#111827"),
    ("Skjern Håndbold", "#15803d", "#facc15"),
    ("Fredericia HK", "#dc2626", "#ffffff"),
    ("TTH Holstebro", "#111827", "#facc15"),
    ("Ribe-Esbjerg HH", "#004b93", "#facc15"),
    ("Mors-Thy Håndbold", "#004691", "#ffffff"),
    ("SAH Skanderborg AGF", "#15803d", "#111827"),
    ("KIF Kolding", "#dc2626", "#ffffff"),
    ("SønderjyskE Herrer", "#004691", "#ffffff"),
    ("Nordsjælland Håndbold", "#15803d", "#ffffff"),
    ("TMS Ringsted", "#15803d", "#111827"),
    ("Grindsted GIF", "#dc2626", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DK", "1. Division Herrer (DK)", "Herrer", "Danmark", "2026/2027", [
    ("HØJ Elite", "#dc2626", "#111827"),
    ("HC Midtjylland", "#004b93", "#ffffff"),
    ("Aarhus HC", "#111827", "#ffffff"),
    ("Lemvig-Thyborøn Håndbold", "#dc2626", "#ffffff"),
    ("Skive fH", "#004691", "#ffffff"),
    ("Rækker Mølle Håndbold", "#15803d", "#facc15"),
    ("TM Tønder", "#dc2626", "#111827"),
    ("Køge Håndbold", "#004b93", "#ffffff"),
    ("Faaborg ØH", "#004691", "#facc15"),
    ("Roskilde Håndbold", "#15803d", "#111827"),
    ("Otterup HK", "#dc2626", "#ffffff"),
    ("Odder Håndbold", "#004b93", "#facc15"),
    ("Ajax København", "#111827", "#dc2626"),
    ("Vendsyssel Håndbold", "#004691", "#dc2626"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("DK", "Kvindeligaen (DK)", "Kvinder", "Danmark", "2026/2027", [
    ("Team Esbjerg", "#004b93", "#dc2626"),
    ("Odense Håndbold", "#f97316", "#111827"),
    ("Ikast Håndbold", "#111827", "#facc15"),
    ("Nykøbing Falster Håndbold", "#facc15", "#004691"),
    ("Viborg HK", "#15803d", "#ffffff"),
    ("København Håndbold", "#111827", "#ec4899"),
    ("SønderjyskE Kvinder", "#004691", "#ffffff"),
    ("Horsens Håndbold Elite", "#facc15", "#111827"),
    ("Silkeborg-Voel KFUM", "#15803d", "#111827"),
    ("Ringkøbing Håndbold", "#dc2626", "#ffffff"),
    ("Skanderborg Håndbold", "#15803d", "#ffffff"),
    ("EH Aalborg", "#dc2626", "#111827"),
    ("Bjerringbro FH", "#004b93", "#ffffff"),
    ("Aarhus Håndbold Kvinder", "#111827", "#dc2626"),
])

# --- SE: Handbollsligan Herr (14), Dam (14), Herrallsvenskan (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("SE", "Handbollsligan Herr", "Herrar", "Sverige", "2026/2027", [
    ("IK Sävehof", "#facc15", "#111827"),
    ("Ystads IF HF", "#ffffff", "#004b93"),
    ("IFK Kristianstad", "#f97316", "#15803d"),
    ("Alingsås HK", "#004691", "#ffffff"),
    ("Hammarby IF HF", "#15803d", "#ffffff"),
    ("Eskilstuna Guif", "#dc2626", "#ffffff"),
    ("IFK Skövde HK", "#004b93", "#ffffff"),
    ("HK Malmö", "#111827", "#dc2626"),
    ("OV Helsingborg", "#dc2626", "#004691"),
    ("HF Karlskrona", "#f97316", "#111827"),
    ("Amo HK", "#111827", "#facc15"),
    ("Önnereds HK", "#15803d", "#ffffff"),
    ("Hallby IF", "#004b93", "#ffffff"),
    ("VästeråsIrsta HF", "#111827", "#facc15"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("SE", "Handbollsligan Dam", "Damer", "Sverige", "2026/2027", [
    ("IK Sävehof Dam", "#facc15", "#111827"),
    ("Skuru IK", "#15803d", "#ffffff"),
    ("H65 Höör", "#dc2626", "#111827"),
    ("Skara HF", "#7e22ce", "#ffffff"),
    ("Önnereds HK Dam", "#15803d", "#ffffff"),
    ("VästeråsIrsta HF Dam", "#111827", "#facc15"),
    ("Kristianstad HK", "#f97316", "#15803d"),
    ("Kungälvs HK", "#15803d", "#111827"),
    ("Skövde HF", "#004b93", "#ffffff"),
    ("IF Hallby HK Dam", "#004b93", "#ffffff"),
    ("BK Heid", "#dc2626", "#111827"),
    ("Boden Handboll", "#004691", "#ffffff"),
    ("HK Aranäs", "#004b93", "#ffffff"),
    ("Ystads IF Dam", "#004b93", "#facc15"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("SE", "Herrallsvenskan (SE)", "Herrar", "Sverige", "2026/2027", [
    ("Lugi HF", "#800020", "#ffffff"),
    ("Redbergslids IK", "#004b93", "#ffffff"),
    ("HK Varberg", "#15803d", "#ffffff"),
    ("Växjö HF", "#004b93", "#facc15"),
    ("Tyresö Handboll", "#facc15", "#dc2626"),
    ("Kungälvs HK Herr", "#15803d", "#111827"),
    ("Anderstorps SK", "#dc2626", "#ffffff"),
    ("IFK Ystad HK", "#dc2626", "#111827"),
    ("Rimbo HK", "#15803d", "#facc15"),
    ("Vinslövs HK", "#004b93", "#facc15"),
    ("HK Torslanda", "#004691", "#ffffff"),
    ("HK Aranäs Herr", "#004b93", "#ffffff"),
    ("Lindesberg IF", "#f97316", "#111827"),
    ("IFK Tumba", "#004b93", "#ffffff"),
])

# --- NO: REMA 1000-ligaen Menn (14), Kvinner (14), 1. divisjon (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NO", "REMA 1000-ligaen Menn", "Menn", "Norge", "2026/2027", [
    ("Kolstad Håndball", "#dc2626", "#111827"),
    ("Elverum Håndball", "#111827", "#facc15"),
    ("Runar Sandefjord", "#004b93", "#ffffff"),
    ("ØIF Arendal", "#dc2626", "#111827"),
    ("Drammen HK", "#004691", "#facc15"),
    ("Nærbø IL", "#004b93", "#ffffff"),
    ("Bækkelaget Håndball", "#facc15", "#004691"),
    ("Haslum HK", "#dc2626", "#111827"),
    ("Halden Topphåndball", "#004691", "#ffffff"),
    ("Fjellhammer IL", "#15803d", "#ffffff"),
    ("Bergen Håndball", "#dc2626", "#111827"),
    ("Sandnes Håndballklubb", "#004b93", "#facc15"),
    ("Follo HK", "#dc2626", "#111827"),
    ("Kristiansand Topphåndball", "#111827", "#d4a359"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NO", "REMA 1000-ligaen Kvinner", "Kvinner", "Norge", "2026/2027", [
    ("Vipers Kristiansand", "#ec4899", "#111827"),
    ("Storhamar Håndball Elite", "#facc15", "#004691"),
    ("Sola HK", "#facc15", "#111827"),
    ("Larvik HK", "#dc2626", "#ffffff"),
    ("Molde Elite", "#004b93", "#ffffff"),
    ("Byåsen Håndball Elite", "#dc2626", "#111827"),
    ("Tertnes Håndball Elite", "#004691", "#ffffff"),
    ("Fana Håndball", "#dc2626", "#111827"),
    ("Oppsal Håndball", "#004b93", "#ffffff"),
    ("Romerike Ravens", "#15803d", "#111827"),
    ("Gjerpen HK Skien", "#15803d", "#ffffff"),
    ("Fredrikstad Ballklubb", "#dc2626", "#111827"),
    ("Follo HK Damer", "#dc2626", "#ffffff"),
    ("Haslum Damer", "#dc2626", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("NO", "1. divisjon Håndball (NO)", "Menn / Kvinner", "Norge", "2026/2027", [
    ("Sandefjord Håndball", "#004b93", "#ffffff"),
    ("Viking TIF", "#004691", "#facc15"),
    ("Charlottenlund SK", "#dc2626", "#ffffff"),
    ("MELHUS IL", "#dc2626", "#111827"),
    ("Falk Horten", "#004b93", "#ffffff"),
    ("Ryger Stavanger", "#111827", "#004b93"),
    ("Bodø HK", "#facc15", "#111827"),
    ("ROS Håndball", "#15803d", "#ffffff"),
    ("Lillestrøm Håndballklubb", "#facc15", "#111827"),
    ("Nøtterøy Håndball", "#004b93", "#facc15"),
    ("Åsane Håndball", "#f97316", "#111827"),
    ("Levanger HK", "#15803d", "#ffffff"),
    ("Nordstrand IF", "#004b93", "#ffffff"),
    ("Flint Tønsberg", "#dc2626", "#111827"),
])

# --- FI: Aktialiiga Miehet (10) & Aktialiiga Naiset (8) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FI", "Aktialiiga Miehet (FI)", "Miehet", "Suomi", "2026/2027", [
    ("Riihimäen Cocks", "#dc2626", "#111827"),
    ("BK-46", "#dc2626", "#ffffff"),
    ("Dicken", "#004b93", "#facc15"),
    ("HIFK Handball", "#dc2626", "#004b93"),
    ("GrIFK", "#15803d", "#ffffff"),
    ("SIF Sjundeå", "#facc15", "#111827"),
    ("ÅIFK", "#facc15", "#111827"),
    ("EIF", "#15803d", "#ffffff"),
    ("HC Tallinna FI", "#004691", "#ffffff"),
    ("Atlas Vantaa", "#004b93", "#dc2626"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("FI", "Aktialiiga Naiset (FI)", "Naiset", "Suomi", "2026/2027", [
    ("HIFK Naiset", "#dc2626", "#004b93"),
    ("GrIFK Naiset", "#15803d", "#ffffff"),
    ("Dicken Naiset", "#004b93", "#facc15"),
    ("BK-46 Naiset", "#dc2626", "#ffffff"),
    ("SIF Naiset", "#facc15", "#111827"),
    ("Atlas Vantaa Naiset", "#004b93", "#dc2626"),
    ("KYIF", "#15803d", "#facc15"),
    ("ÅIFK Naiset", "#facc15", "#111827"),
])

# --- PL: ORLEN Superliga Mężczyzn (14), Kobiet (10), Liga Centralna (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("PL", "ORLEN Superliga Mężczyzn", "Mężczyźni", "Polska", "2026/2027", [
    ("Industria Kielce", "#facc15", "#004b93"),
    ("ORLEN Wisła Płock", "#004691", "#ffffff"),
    ("Górnik Zabrze", "#dc2626", "#004b93"),
    ("KGHM Chrobry Głogów", "#004b93", "#f97316"),
    ("Energa MKS Kalisz", "#004691", "#ffffff"),
    ("Azoty-Puławy", "#004b93", "#ffffff"),
    ("Torus Wybrzeże Gdańsk", "#dc2626", "#004691"),
    ("Arged Rebud KPR Ostrovia", "#dc2626", "#ffffff"),
    ("COROTOP Gwardia Opole", "#004b93", "#facc15"),
    ("MKS Zagłębie Lubin", "#f97316", "#111827"),
    ("Piotrkowianin Piotrków", "#004b93", "#dc2626"),
    ("Zepter KPR Legionowo", "#004691", "#ffffff"),
    ("MMTS Kwidzyn", "#dc2626", "#111827"),
    ("Śląsk Wrocław", "#15803d", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("PL", "ORLEN Superliga Kobiet", "Kobiety", "Polska", "2026/2027", [
    ("MKS Zagłębie Lubin K", "#f97316", "#111827"),
    ("MKS FunFloor Lublin", "#15803d", "#ffffff"),
    ("KPR Gminy Kobierzyce", "#15803d", "#facc15"),
    ("Piotrcovia Piotrków", "#004b93", "#dc2626"),
    ("MKS Urbis Gniezno", "#dc2626", "#111827"),
    ("EKS Start Elbląg", "#004691", "#facc15"),
    ("KPR Ruch Chorzów", "#004b93", "#ffffff"),
    ("Młyny Stoisław Koszalin", "#15803d", "#111827"),
    ("Sośnica Gliwice", "#dc2626", "#ffffff"),
    ("Energa Szczypiorno Kalisz", "#004691", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("PL", "Liga Centralna (PL)", "Mężczyźni", "Polska", "2026/2027", [
    ("KPR Padwa Zamość", "#facc15", "#dc2626"),
    ("Handball Stal Mielec", "#004b93", "#ffffff"),
    ("Nielba Wągrowiec", "#facc15", "#111827"),
    ("Grot Blachy Pruszyński Anilana", "#004691", "#ffffff"),
    ("Siódemka Miedź Legnica", "#004b93", "#dc2626"),
    ("Jurand Ciechanów", "#004691", "#facc15"),
    ("AKPR AZS AWF Biała Podlaska", "#15803d", "#ffffff"),
    ("Pogoń Szczecin", "#800020", "#004b93"),
    ("Olimpia MEDEX Piekary", "#004b93", "#ffffff"),
    ("SMS ZPRP Kielce", "#facc15", "#004b93"),
    ("KPR Żukowo", "#15803d", "#111827"),
    ("Grunwald Poznań", "#15803d", "#ffffff"),
    ("MKS Wieluń", "#dc2626", "#ffffff"),
    ("AZS UW Warszawa", "#15803d", "#111827"),
])

# --- IT: Serie A Gold (14), Serie A1 Femminile (12), Serie A Silver (14) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("IT", "Serie A Gold Maschile", "Seniores Masc.", "Italia", "2026/2027", [
    ("Sidea Group Junior Fasano", "#004b93", "#ffffff"),
    ("SSV Brixen Handball", "#15803d", "#ffffff"),
    ("Raimond Sassari", "#004691", "#dc2626"),
    ("Albatro Siracusa", "#004b93", "#ffffff"),
    ("Conversano Pallamano", "#15803d", "#ffffff"),
    ("SSV Bozen Loacker", "#dc2626", "#ffffff"),
    ("Alperia Black Devils Merano", "#111827", "#dc2626"),
    ("Cassano Magnago", "#800020", "#ffffff"),
    ("Pressano Pallamano", "#facc15", "#111827"),
    ("Macagi Cingoli", "#dc2626", "#111827"),
    ("Sparer Eppan", "#facc15", "#004b93"),
    ("Publiesse Chiaravalle", "#004b93", "#ffffff"),
    ("Secchia Rubiera", "#dc2626", "#111827"),
    ("Camerano Pallamano", "#facc15", "#004691"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("IT", "Serie A1 Femminile", "Seniores Fem.", "Italia", "2026/2027", [
    ("AC Life Style Erice", "#15803d", "#111827"),
    ("Jomi Salerno", "#004b93", "#dc2626"),
    ("Cassa Rurale Pontinia", "#dc2626", "#004691"),
    ("SSV Brixen Südtirol F", "#15803d", "#ffffff"),
    ("Cassano Magnago F", "#800020", "#ffffff"),
    ("Mezzocorona Pallamano", "#facc15", "#15803d"),
    ("Casalgrande Padana", "#dc2626", "#111827"),
    ("Ali-Best Espresso Mestrino", "#15803d", "#facc15"),
    ("Cellini Padova", "#004b93", "#ffffff"),
    ("Teramo Pallamano", "#dc2626", "#ffffff"),
    ("Ariosto Ferrara", "#004691", "#facc15"),
    ("Leno Pallamano", "#facc15", "#111827"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("IT", "Serie A Silver (IT)", "Seniores Masc.", "Italia", "2026/2027", [
    ("HC Trieste", "#dc2626", "#ffffff"),
    ("Cologne Pallamano", "#111827", "#facc15"),
    ("Campus Italia", "#004b93", "#ffffff"),
    ("Verdeazzurro Sassari", "#15803d", "#004b93"),
    ("Romagna Handball", "#dc2626", "#facc15"),
    ("Lions Teramo", "#111827", "#dc2626"),
    ("Molteno Pallamano", "#f97316", "#111827"),
    ("Carpi Pallamano", "#dc2626", "#ffffff"),
    ("Belluno Pallamano", "#facc15", "#004b93"),
    ("Bologna United", "#dc2626", "#004b93"),
    ("Haenna Enna", "#facc15", "#15803d"),
    ("Salerno Pallamano", "#800020", "#ffffff"),
    ("Mascalucia", "#004b93", "#facc15"),
    ("Palermo Pallamano", "#ec4899", "#111827"),
])

# --- BR: Liga Nacional de Handebol CBHb Masculino (18) & Feminino (18) ---
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("BR", "Liga Nacional CBHb Masc.", "Adulto Masc.", "Brasil", "2026/2027", [
    ("EC Pinheiros", "#004b93", "#111827"),
    ("Handebol Taubaté", "#004691", "#facc15"),
    ("Itajaí / AHC", "#15803d", "#facc15"),
    ("Praia Clube / Uberlândia", "#facc15", "#111827"),
    ("Nacional Handebol Clube", "#dc2626", "#ffffff"),
    ("São Caetano Handebol", "#004b93", "#ffffff"),
    ("Guarulhos / ADG", "#15803d", "#dc2626"),
    ("Maringá Handebol", "#15803d", "#ffffff"),
    ("Cascavel Handebol", "#facc15", "#004691"),
    ("Clube Português do Recife", "#dc2626", "#15803d"),
    ("Carajás / Pará", "#004691", "#dc2626"),
    ("GHC / Piauí", "#15803d", "#facc15"),
    ("Seme / Arujá", "#004b93", "#f97316"),
    ("Londrina Handebol", "#004b93", "#ffffff"),
    ("Handebol Blumenau", "#dc2626", "#004691"),
    ("Sorriso Handebol", "#15803d", "#facc15"),
    ("Niterói Handebol", "#004691", "#ffffff"),
    ("Ceará Handebol", "#111827", "#ffffff"),
])
INTERNATIONAL_CLUB_DIRECTORY += _make_entries("BR", "Liga Nacional CBHb Fem.", "Adulto Fem.", "Brasil", "2026/2027", [
    ("EC Pinheiros Fem.", "#004b93", "#111827"),
    ("UnC Concórdia", "#15803d", "#facc15"),
    ("Clube Português Recife Fem.", "#dc2626", "#15803d"),
    ("Guarulhos / ADG Fem.", "#15803d", "#dc2626"),
    ("Cascavel Handebol Fem.", "#facc15", "#004691"),
    ("São Bernardo / Metodista", "#004b93", "#facc15"),
    ("Criciúma Handebol", "#facc15", "#111827"),
    ("Blumenau Handebol Fem.", "#dc2626", "#004691"),
    ("Maringá Handebol Fem.", "#15803d", "#ffffff"),
    ("Praia Clube Fem.", "#facc15", "#111827"),
    ("São Carlos Handebol", "#dc2626", "#ffffff"),
    ("Jundiaí Handebol", "#004b93", "#dc2626"),
    ("FME Balneário Camboriú", "#004691", "#facc15"),
    ("Santa Helena / PR", "#15803d", "#ffffff"),
    ("Sport Club Recife Fem.", "#dc2626", "#111827"),
    ("Ribeirão Preto Handebol", "#dc2626", "#ffffff"),
    ("Bauru Handebol", "#004b93", "#facc15"),
    ("Fortaleza Handebol", "#004691", "#dc2626"),
])


# ---------------------------------------------------------------------------
# Helpers: Dynamic Logo Directory, Monogram & Copyright-Safe SVG Crest
# ---------------------------------------------------------------------------

def get_club_logos_dir() -> Path:
    from . import db as _db

    d = _db.DATA_DIR / "club_logos"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _normalize_slug(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", str(text or ""))
    plain = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", "", plain.lower())


def compute_club_monogram(club_name: str) -> str:
    """Compute crisp 2–3 character monogram for shield crest (e.g. 'Walddörfer SV' -> 'WSV')."""
    raw = str(club_name or "").strip()
    if not raw:
        return "HC"
    parts = [p for p in re.split(r"[\s/\-–]+", raw) if p]
    # Check if an uppercase acronym already exists (e.g., THW, TSV, HSG, PSG, HBC, EC)
    uppers = [re.sub(r"[^A-Za-zÀ-ÿ]", "", p) for p in parts]
    uppers = [u for u in uppers if u]
    if not uppers:
        return "HC"
    # Known multi-word patterns
    if len(uppers) >= 2 and uppers[0].upper() in ("WALDDÖRFER", "WALDDORFER") and uppers[1].upper() == "SV":
        return "WSV"
    if len(uppers[0]) in (2, 3) and uppers[0].isupper() and uppers[0] not in ("FC", "SC", "HC", "CB", "BM", "SV", "TV", "IF", "HK", "HF", "IL", "EC", "AD", "CF", "CS", "CD"):
        return uppers[0].upper()
    if len(uppers) >= 3:
        return (uppers[0][0] + uppers[1][0] + uppers[2][0]).upper()
    if len(uppers) == 2:
        a, b = uppers[0], uppers[1]
        if a.upper() in ("FC", "SC", "HC", "BM", "SV", "TV", "IF", "HK", "HF", "EC", "SG", "AD", "CF", "CS", "CD", "AC"):
            return (a.upper() + b[0].upper())[:3]
        if a.upper() in ("VF", "VFL"):
            return (a[0] + b[:2]).upper()
        if b.upper() in ("SV", "TV", "HC", "HF", "HK", "IF", "IL", "SC", "FC"):
            return (a[0] + b[:2]).upper()
        return (a[:2] + b[0]).upper()
    return uppers[0][:3].upper()


def _contrast_text_color(hex_col: str) -> str:
    h = hex_col.lstrip("#")
    if len(h) != 6:
        return "#ffffff"
    try:
        r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
        lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
        return "#0a0b0e" if lum > 0.62 else "#f8fafc"
    except ValueError:
        return "#ffffff"


def _pick_club_colors(club_name: str, primary: str = "", secondary: str = "") -> Tuple[str, str]:
    p = str(primary or "").strip()
    s = str(secondary or "").strip()
    if re.match(r"^#[0-9a-fA-F]{6}$", p):
        sec = s if re.match(r"^#[0-9a-fA-F]{6}$", s) else "#f8fafc"
        return (p, sec)
    digest = hashlib.md5(_normalize_slug(club_name).encode("utf-8")).digest()
    return _FALLBACK_PALETTES[digest[0] % len(_FALLBACK_PALETTES)]


def generate_club_crest_svg(
    club_name: str,
    primary_color: str = "",
    secondary_color: str = "",
    country: str = "",
) -> str:
    """Generate a crisp, copyright-safe 64x64 shield SVG crest with club colors & monogram."""
    p_col, s_col = _pick_club_colors(club_name, primary_color, secondary_color)
    mono = html.escape(compute_club_monogram(club_name))
    txt_col = _contrast_text_color(p_col)
    font_size = 20 if len(mono) <= 2 else 17
    stroke_col = s_col if s_col.lower() != p_col.lower() else "#d4a359"
    # Clean Broadcast Shield SVG (no external URLs, zero scripts)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="{html.escape(club_name)}">'
        f'<defs><clipPath id="sh"><path d="M8 7h48v25c0 16-24 26-24 26S8 48 8 32V7z"/></clipPath></defs>'
        f'<g clip-path="url(#sh)">'
        f'<rect x="0" y="0" width="64" height="64" fill="{p_col}"/>'
        f'<polygon points="0,46 64,14 64,28 0,60" fill="{s_col}" opacity="0.28"/>'
        f'<rect x="0" y="0" width="64" height="10" fill="{s_col}" opacity="0.20"/>'
        f'</g>'
        f'<path d="M8 7h48v25c0 16-24 26-24 26S8 48 8 32V7z" fill="none" stroke="{stroke_col}" stroke-width="3.2" stroke-linejoin="round"/>'
        f'<text x="32" y="39" text-anchor="middle" font-family="system-ui,-apple-system,Segoe UI,Arial,sans-serif" font-weight="900" font-size="{font_size}" letter-spacing="-0.5" fill="{txt_col}">{mono}</text>'
        f'</svg>'
    )


# ---------------------------------------------------------------------------
# Logo Validation, XSS Sanitization & Local Storage
# ---------------------------------------------------------------------------

def sanitize_svg_bytes(raw_bytes: bytes) -> bytes:
    """Strip unsafe tags, event handlers, and javascript: URIs from uploaded/fetched SVG bytes."""
    txt = raw_bytes.decode("utf-8", errors="ignore")
    if "<svg" not in txt.lower():
        raise ValueError("Ungültige SVG-Datei (kein <svg>-Tag gefunden).")
    txt = re.sub(r"<script[\s\S]*?</script\s*>", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<foreignObject[\s\S]*?</foreignObject\s*>", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<iframe[\s\S]*?</iframe\s*>", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", txt, flags=re.IGNORECASE)
    txt = re.sub(r"javascript\s*:", "", txt, flags=re.IGNORECASE)
    return txt.encode("utf-8")


def validate_and_sanitize_logo(raw_bytes: bytes, filename: str) -> Tuple[bytes, str]:
    """Validate magic bytes & size for PNG/JPG/WEBP/SVG logo and return (safe_bytes, normalized_ext)."""
    if not raw_bytes:
        raise ValueError("Leere Datei.")
    if len(raw_bytes) > MAX_LOGO_BYTES:
        raise ValueError("Logo ist zu groß (maximal 3 MB).")
    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_LOGO_EXTS:
        # Sniff by header
        if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
            ext = ".png"
        elif raw_bytes.startswith(b"\xff\xd8\xff"):
            ext = ".jpg"
        elif raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
            ext = ".webp"
        elif b"<svg" in raw_bytes[:2048].lower():
            ext = ".svg"
        else:
            raise ValueError("Unterstützte Formate: PNG, JPG, SVG, WEBP.")

    if ext == ".jpeg":
        ext = ".jpg"

    if ext == ".png":
        if not raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("Datei ist kein gültiges PNG-Bild.")
        return (raw_bytes, ".png")
    if ext == ".jpg":
        if not raw_bytes.startswith(b"\xff\xd8\xff"):
            raise ValueError("Datei ist kein gültiges JPG-Bild.")
        return (raw_bytes, ".jpg")
    if ext == ".webp":
        if not (len(raw_bytes) >= 12 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP"):
            raise ValueError("Datei ist kein gültiges WEBP-Bild.")
        return (raw_bytes, ".webp")
    if ext == ".svg":
        safe = sanitize_svg_bytes(raw_bytes)
        return (safe, ".svg")

    raise ValueError("Nicht unterstütztes Bildformat.")


def save_custom_club_logo(conn: Any, entry_id: int, raw_bytes: bytes, filename: str) -> dict[str, Any]:
    row = conn.execute("SELECT id, club_name, logo_path FROM club_directory WHERE id = ?", (int(entry_id),)).fetchone()
    if not row:
        raise ValueError("Vereinseintrag nicht gefunden.")
    safe_bytes, ext = validate_and_sanitize_logo(raw_bytes, filename)
    logos_dir = get_club_logos_dir()

    # Delete previous logo file for this club entry if different extension
    old_lp = str(row["logo_path"] or "").strip()
    if old_lp:
        old_p = logos_dir / Path(old_lp).name
        if old_p.exists() and old_p.is_file():
            old_p.unlink(missing_ok=True)

    out_name = f"club_{int(entry_id)}{ext}"
    out_path = logos_dir / out_name
    out_path.write_bytes(safe_bytes)
    conn.execute("UPDATE club_directory SET logo_path = ? WHERE id = ?", (out_name, int(entry_id)))
    return {
        "ok": True,
        "entry_id": int(entry_id),
        "format": ext.lstrip("."),
        "bytes": len(safe_bytes),
        "logo_url": f"/api/clubs/directory/{int(entry_id)}/logo?v={len(safe_bytes)}",
        "has_custom_logo": True,
    }


def delete_custom_club_logo(conn: Any, entry_id: int) -> bool:
    row = conn.execute("SELECT id, logo_path FROM club_directory WHERE id = ?", (int(entry_id),)).fetchone()
    if not row:
        return False
    old_lp = str(row["logo_path"] or "").strip()
    if old_lp:
        (get_club_logos_dir() / Path(old_lp).name).unlink(missing_ok=True)
    conn.execute("UPDATE club_directory SET logo_path = '' WHERE id = ?", (int(entry_id),))
    return True


def import_logos_from_folder(conn: Any, folder_path: Path | str) -> dict[str, Any]:
    """Match PNG/JPG/SVG/WEBP logo files in a local folder to club_directory entries by name/monogram."""
    folder = Path(folder_path)
    if not folder.exists() or not folder.is_dir():
        return {"ok": False, "error": f"Ordner nicht gefunden: {folder}", "imported": 0, "matched": [], "unmatched": []}

    rows = conn.execute("SELECT id, club_name FROM club_directory").fetchall()
    by_slug: dict[str, list[int]] = {}
    by_mono: dict[str, list[int]] = {}
    for r in rows:
        cid = int(r["id"])
        cname = str(r["club_name"] or "")
        slug = _normalize_slug(cname)
        if slug:
            by_slug.setdefault(slug, []).append(cid)
        mono = _normalize_slug(compute_club_monogram(cname))
        if mono:
            by_mono.setdefault(mono, []).append(cid)

    matched: list[dict[str, Any]] = []
    unmatched: list[str] = []
    for f in sorted(folder.iterdir()):
        if not f.is_file() or f.suffix.lower() not in ALLOWED_LOGO_EXTS:
            continue
        stem_slug = _normalize_slug(f.stem)
        if not stem_slug:
            unmatched.append(f.name)
            continue
        target_ids = by_slug.get(stem_slug) or []
        if not target_ids and len(stem_slug) >= 3:
            # Substring match (e.g. "barcelona" -> "FC Barcelona", "thw" -> "THW Kiel")
            target_ids = by_mono.get(stem_slug) or []
        if not target_ids and len(stem_slug) >= 4:
            for s, cids in by_slug.items():
                if stem_slug in s or s in stem_slug:
                    target_ids = cids
                    break
        if not target_ids:
            unmatched.append(f.name)
            continue
        try:
            raw = f.read_bytes()
            for cid in target_ids[:10]:
                save_custom_club_logo(conn, cid, raw, f.name)
            matched.append({"file": f.name, "entry_ids": target_ids[:10]})
        except Exception as exc:
            _LOGGER.debug("Logo import skipped %s: %s", f.name, exc)
            unmatched.append(f.name)

    return {
        "ok": True,
        "imported": len(matched),
        "matched": matched,
        "unmatched": unmatched,
    }


def _http_get_json(url: str, timeout: float = 7.0) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "DAVID-Handball/2.2 (local desktop logo helper)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def _http_get_bytes(url: str, timeout: float = 8.0) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "DAVID-Handball/2.2 (local desktop logo helper)"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read(MAX_LOGO_BYTES + 1)
        if len(data) > MAX_LOGO_BYTES:
            raise ValueError("Bild zu groß (> 3 MB).")
        return data


def fetch_club_logo_locally(conn: Any, entry_id: int) -> dict[str, Any]:
    """User-triggered local fetch of a club crest from Wikipedia/Wikimedia into data/club_logos/."""
    row = conn.execute(
        "SELECT id, club_name, country FROM club_directory WHERE id = ?",
        (int(entry_id),),
    ).fetchone()
    if not row:
        return {"ok": False, "error": "Vereinseintrag nicht gefunden."}
    club_name = str(row["club_name"] or "").strip()
    country = str(row["country"] or "DE").strip().upper()
    pref_wiki = COUNTRY_META_MAP.get(country, {}).get("wiki", "en")
    wikis = [pref_wiki] if pref_wiki == "en" else [pref_wiki, "en"]

    logo_keywords = ("logo", "wappen", "crest", "escudo", "blason", "emblem", "badge", "simbolo", "herb", "logga", "vaakuna", "merkki")
    bad_keywords = ("flag", "map", "stadium", "arena", "hall", "player", "coach", "commons-logo", "wikimedia", "question", "edit-clear")

    for wiki in wikis:
        try:
            q = urllib.parse.quote(f"{club_name} handball")
            sr_url = f"https://{wiki}.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&srlimit=3&format=json"
            sr = _http_get_json(sr_url)
            hits = sr.get("query", {}).get("search", [])
            if not hits:
                q2 = urllib.parse.quote(club_name)
                sr_url2 = f"https://{wiki}.wikipedia.org/w/api.php?action=query&list=search&srsearch={q2}&srlimit=2&format=json"
                hits = _http_get_json(sr_url2).get("query", {}).get("search", [])
            for hit in hits:
                title = hit.get("title") or ""
                if not title:
                    continue
                t_enc = urllib.parse.quote(title)
                img_api = f"https://{wiki}.wikipedia.org/w/api.php?action=query&titles={t_enc}&prop=images&imlimit=25&format=json"
                pages = _http_get_json(img_api).get("query", {}).get("pages", {})
                img_titles: list[str] = []
                for pdata in pages.values():
                    for im in pdata.get("images") or []:
                        it = str(im.get("title") or "")
                        low = it.lower()
                        if not any(low.endswith(ext) for ext in ALLOWED_LOGO_EXTS):
                            continue
                        if any(bk in low for bk in bad_keywords):
                            continue
                        if any(lk in low for lk in logo_keywords):
                            img_titles.append(it)
                if not img_titles:
                    continue
                # Prefer SVG first, then PNG
                img_titles.sort(key=lambda s: (0 if s.lower().endswith(".svg") else (1 if s.lower().endswith(".png") else 2)))
                best_title = urllib.parse.quote(img_titles[0])
                info_api = f"https://{wiki}.wikipedia.org/w/api.php?action=query&titles={best_title}&prop=imageinfo&iiprop=url&format=json"
                info_pages = _http_get_json(info_api).get("query", {}).get("pages", {})
                dl_url = ""
                for ipdata in info_pages.values():
                    infos = ipdata.get("imageinfo") or []
                    if infos and infos[0].get("url"):
                        dl_url = str(infos[0]["url"])
                        break
                if not dl_url:
                    continue
                raw = _http_get_bytes(dl_url)
                saved = save_custom_club_logo(conn, int(entry_id), raw, img_titles[0])
                saved["source"] = f"{wiki}.wikipedia.org"
                saved["message"] = f"Logo lokal geladen ({img_titles[0].split(':', 1)[-1]})."
                return saved
        except Exception as exc:
            _LOGGER.debug("Logo fetch failed wiki=%s club=%s: %s", wiki, club_name, exc)
            continue

    return {
        "ok": False,
        "error": f"Kein freies Logo für „{club_name}“ gefunden (oder offline) – du kannst PNG/JPG/SVG manuell hochladen.",
    }
