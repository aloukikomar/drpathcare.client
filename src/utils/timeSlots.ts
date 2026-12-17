// All your static slots
export const TIME_SLOTS = [
  "5:00 AM - 6:00 AM",
  "6:00 AM - 7:00 AM",
  "7:00 AM - 8:00 AM",
  "8:00 AM - 9:00 AM",
  "9:00 AM - 10:00 AM",
  "10:00 AM - 11:00 AM",
  "11:00 AM - 12:00 PM",
  "12:00 PM - 1:00 PM",
];

// Convert "8:00 AM" → Date object for easier comparison
export function parseTimeString(timeStr: string) {
  const [time, modifier] = timeStr.split(" ");
  let [hours, minutes] = time.split(":").map(Number);

  if (modifier === "PM" && hours !== 12) hours += 12;
  if (modifier === "AM" && hours === 12) hours = 0;

  const now = new Date();
  now.setHours(hours, minutes, 0, 0);
  return now;
}

// Determine if slot is expired for TODAY
export function isSlotExpired(slot: string) {
  const [start] = slot.split(" - ");
  const slotStartDate = parseTimeString(start);
  const now = new Date();
  return now >= slotStartDate; 
}

/** "05:30" (24h) from a label like "5:30 AM - 6:00 AM" (start part). */
export function toStartTime(slotLabel: string): string {
  const [start] = slotLabel.split(" - ");
  const d = parseTimeString(start);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Local "YYYY-MM-DD" for today. */
export function localTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** True only if dateStr is today (local) and the slot's start time ("HH:MM") has been reached. */
export function isSlotStarted(startTime: string, dateStr: string): boolean {
  if (!startTime || dateStr !== localTodayStr()) return false;
  const [h, m] = startTime.split(":").map(Number);
  if (!Number.isFinite(h)) return false;
  const start = new Date();
  start.setHours(h, Number.isFinite(m) ? m : 0, 0, 0);
  return new Date() >= start;
}
