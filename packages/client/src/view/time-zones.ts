import { isValidTimeZone } from "@personal/core"

/** Used when the platform cannot list its time zones (Hermes has no Intl.supportedValuesOf). */
const COMMON_ZONES = [
  "Africa/Abidjan", "Africa/Accra", "Africa/Addis_Ababa", "Africa/Algiers", "Africa/Cairo", "Africa/Casablanca",
  "Africa/Dar_es_Salaam", "Africa/Johannesburg", "Africa/Kampala", "Africa/Khartoum", "Africa/Kinshasa", "Africa/Lagos",
  "Africa/Nairobi", "Africa/Tunis", "America/Anchorage", "America/Bogota", "America/Buenos_Aires", "America/Chicago",
  "America/Denver", "America/Halifax", "America/Lima", "America/Los_Angeles", "America/Mexico_City", "America/New_York",
  "America/Phoenix", "America/Santiago", "America/Sao_Paulo", "America/Toronto", "America/Vancouver", "Asia/Bangkok",
  "Asia/Dhaka", "Asia/Dubai", "Asia/Hong_Kong", "Asia/Jakarta", "Asia/Jerusalem", "Asia/Karachi", "Asia/Kathmandu",
  "Asia/Kolkata", "Asia/Kuala_Lumpur", "Asia/Manila", "Asia/Riyadh", "Asia/Seoul", "Asia/Shanghai", "Asia/Singapore",
  "Asia/Taipei", "Asia/Tehran", "Asia/Tokyo", "Atlantic/Reykjavik", "Australia/Adelaide", "Australia/Brisbane",
  "Australia/Melbourne", "Australia/Perth", "Australia/Sydney", "Europe/Amsterdam", "Europe/Athens", "Europe/Berlin",
  "Europe/Brussels", "Europe/Dublin", "Europe/Helsinki", "Europe/Istanbul", "Europe/Lisbon", "Europe/London",
  "Europe/Madrid", "Europe/Moscow", "Europe/Paris", "Europe/Rome", "Europe/Stockholm", "Europe/Warsaw", "Europe/Zurich",
  "Pacific/Auckland", "Pacific/Honolulu", "UTC",
]

type ListZones = () => string[] | undefined

const platformZones: ListZones = () => (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone")

/** Time zones to choose from in Settings, always including the current one. */
export function timeZoneChoices(current: string, list: ListZones = platformZones): string[] {
  let zones: string[]
  try {
    const listed = list()
    zones = listed && listed.length > 0 ? listed : COMMON_ZONES.filter(isValidTimeZone)
  } catch {
    zones = COMMON_ZONES.filter(isValidTimeZone)
  }
  return zones.includes(current) ? zones : [current, ...zones]
}

/** "America/New_York" to "America/New York". */
export function timeZoneLabel(zone: string): string {
  return zone.replace(/_/g, " ")
}
