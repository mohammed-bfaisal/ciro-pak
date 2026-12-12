from __future__ import annotations

from dataclasses import dataclass

from ..database import CITY_CENTERS


@dataclass(frozen=True)
class LandmarkMatch:
    city: str
    lat: float
    lng: float
    label: str
    matched_keyword: str


# Recognizable landmarks across major Pakistani cities for real incident geocoding
LANDMARKS: list[tuple[str, str, float, float, str]] = [
    # Karachi
    ("empress market", "karachi", 24.8622, 67.0281, "Empress Market, Saddar, Karachi"),
    ("saddar", "karachi", 24.8607, 67.0261, "Saddar Town, Karachi"),
    ("gulshan", "karachi", 24.9204, 67.0942, "Gulshan-e-Iqbal, Karachi"),
    ("clifton", "karachi", 24.8138, 67.0299, "Clifton, Karachi"),
    ("chakiwara", "karachi", 24.8721, 66.9938, "Chakiwara, Lyari, Karachi"),
    ("lyari", "karachi", 24.8742, 66.9945, "Lyari, Karachi"),
    ("korangi", "karachi", 24.8350, 67.1320, "Korangi Industrial Area, Karachi"),
    ("shahrah-e-faisal", "karachi", 24.8678, 67.0825, "Shahrah-e-Faisal, Karachi"),
    ("shahra-e-faisal", "karachi", 24.8678, 67.0825, "Shahrah-e-Faisal, Karachi"),
    ("tariq road", "karachi", 24.8719, 67.0598, "Tariq Road, Karachi"),
    ("nazimabad", "karachi", 24.9130, 67.0338, "Nazimabad, Karachi"),
    ("civil hospital", "karachi", 24.8594, 67.0117, "Civil Hospital, Karachi"),
    ("jinnah hospital", "karachi", 24.8520, 67.0439, "Jinnah Hospital, Karachi"),
    ("defence", "karachi", 24.8048, 67.0577, "DHA Defence, Karachi"),
    ("dha", "karachi", 24.8048, 67.0577, "DHA Defence, Karachi"),
    # Islamabad
    ("blue area", "islamabad", 33.7077, 73.0501, "Blue Area, Islamabad"),
    ("centaurus", "islamabad", 33.7079, 73.0498, "Centaurus Mall, F-8, Islamabad"),
    ("f-10", "islamabad", 33.6960, 73.0124, "F-10 Markaz, Islamabad"),
    ("f-8", "islamabad", 33.7095, 73.0410, "F-8 Markaz, Islamabad"),
    ("f-6", "islamabad", 33.7294, 73.0734, "F-6 Super Market, Islamabad"),
    ("g-9", "islamabad", 33.6889, 73.0315, "G-9 Markaz (Karachi Company), Islamabad"),
    ("zero point", "islamabad", 33.6938, 73.0652, "Zero Point Interchange, Islamabad"),
    ("pims", "islamabad", 33.7022, 73.0528, "PIMS Hospital, G-8, Islamabad"),
    ("faizabad", "islamabad", 33.6639, 73.0816, "Faizabad Interchange, Islamabad"),
    ("aabpara", "islamabad", 33.7074, 73.0846, "Aabpara Market, G-6, Islamabad"),
    # Lahore
    ("liberty", "lahore", 31.5117, 74.3422, "Liberty Market, Gulberg, Lahore"),
    ("gulberg", "lahore", 31.5110, 74.3461, "Gulberg III, Lahore"),
    ("mall road", "lahore", 31.5594, 74.3248, "Mall Road, Lahore"),
    ("canal road", "lahore", 31.5177, 74.3360, "Canal Road, Lahore"),
    ("bhati gate", "lahore", 31.5798, 74.3075, "Bhati Gate, Lahore"),
    ("data darbar", "lahore", 31.5764, 74.3052, "Data Darbar, Lahore"),
    ("anarkali", "lahore", 31.5681, 74.3114, "Anarkali Bazaar, Lahore"),
    ("johar town", "lahore", 31.4697, 74.2728, "Johar Town, Lahore"),
    # Rawalpindi
    ("nullah lai", "rawalpindi", 33.6054, 73.0542, "Nullah Lai, Rawalpindi"),
    ("commercial market", "rawalpindi", 33.6362, 73.0725, "Commercial Market, Rawalpindi"),
    ("raja bazaar", "rawalpindi", 33.6152, 73.0544, "Raja Bazaar, Rawalpindi"),
    # Peshawar
    ("qissa khwani", "peshawar", 34.0084, 71.5740, "Qissa Khwani Bazaar, Peshawar"),
    ("kabul river", "peshawar", 34.0220, 71.6150, "Ring Road / Kabul River, Peshawar"),
    # Multan
    ("hussain agahi", "multan", 30.1956, 71.4687, "Hussain Agahi, Multan"),
    ("vehari chowk", "multan", 30.1795, 71.5030, "Vehari Chowk, Multan"),
    # Faisalabad
    ("d-ground", "faisalabad", 31.4092, 73.1066, "D-Ground, Faisalabad"),
    ("clock tower", "faisalabad", 31.4187, 73.0791, "Clock Tower, Faisalabad"),
    # Quetta
    ("jinnah road", "quetta", 30.1930, 67.0110, "Jinnah Road, Quetta"),
    # Hyderabad
    ("latifabad", "hyderabad", 25.3672, 68.3526, "Latifabad, Hyderabad"),
]


def geocode_transcript(transcript: str, fallback_city: str = "karachi") -> LandmarkMatch:
    """Resolve landmarks or city names mentioned in the transcript to coordinates."""
    lowered = transcript.lower()

    for keyword, city, lat, lng, label in LANDMARKS:
        if keyword in lowered:
            return LandmarkMatch(
                city=city,
                lat=lat,
                lng=lng,
                label=label,
                matched_keyword=keyword,
            )

    for city_key, (lat, lng, city_label) in CITY_CENTERS.items():
        if city_key in lowered:
            return LandmarkMatch(
                city=city_key,
                lat=lat,
                lng=lng,
                label=f"{city_label} Central District",
                matched_keyword=city_key,
            )

    safe_city = fallback_city if fallback_city in CITY_CENTERS else "karachi"
    lat, lng, city_label = CITY_CENTERS[safe_city]
    return LandmarkMatch(
        city=safe_city,
        lat=lat,
        lng=lng,
        label=f"{city_label} Dispatch Zone",
        matched_keyword="default_city",
    )


def find_mentioned_cities(transcript: str) -> list[str]:
    lowered = transcript.lower()
    mentioned: set[str] = set()
    for city_key in CITY_CENTERS:
        if city_key in lowered:
            mentioned.add(city_key)
    for keyword, city, _, _, _ in LANDMARKS:
        if keyword in lowered:
            mentioned.add(city)
    return sorted(mentioned)
