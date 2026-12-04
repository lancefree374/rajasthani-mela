export type ScanLocation = "gate" | "dinner";

export interface ScanPolicy {
  allowedLocations: readonly ScanLocation[];
  frequency: "once_per_location_per_event" | "once_per_location_per_day" | "once_per_event";
}

export const TICKET_SCAN_POLICIES: {
  choki_dhani: ScanPolicy | null;
  vendor: ScanPolicy;
} = {
  choki_dhani: {
    allowedLocations: ["gate", "dinner"],
    frequency: "once_per_location_per_event",
  },
  vendor: {
    allowedLocations: ["gate"],
    frequency: "once_per_location_per_day",
  },
};

export function buildScanKey(
  eventId: string,
  policy: ScanPolicy | null,
  location: ScanLocation,
  dateAssignment: "event_daily" | "event_once" | "two_locations" | "unmapped",
  eventDate: string,
  regNum: string,
) {
  const dateKey = policy?.frequency === "once_per_location_per_day" || dateAssignment === "event_daily" ? eventDate : "event";
  const locationKey = policy?.frequency === "once_per_event" ? "event" : location;
  return `${eventId}:${locationKey}:${dateKey}:${regNum}`;
}

