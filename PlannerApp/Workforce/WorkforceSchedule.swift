import Foundation

/// A five-field cron expression: minute, hour, day of month, month, day of week (0 or 7 = Sunday).
/// Supports `*`, numbers, lists, ranges and steps. No names and no `?`, `L` or `#`.
struct WFCron: Equatable {
    let minutes: Set<Int>
    let hours: Set<Int>
    let days: Set<Int>
    let months: Set<Int>
    /// 0 = Sunday … 6 = Saturday.
    let weekdays: Set<Int>
    let dayIsWildcard: Bool
    let weekdayIsWildcard: Bool

    init?(_ text: String) {
        let fields = text.split(whereSeparator: { $0 == " " || $0 == "\t" }).map(String.init)
        guard fields.count == 5,
              let minutes = WFCron.field(fields[0], 0...59),
              let hours = WFCron.field(fields[1], 0...23),
              let days = WFCron.field(fields[2], 1...31),
              let months = WFCron.field(fields[3], 1...12),
              let weekdays = WFCron.field(fields[4], 0...7) else { return nil }
        self.minutes = minutes
        self.hours = hours
        self.days = days
        self.months = months
        self.weekdays = Set(weekdays.map { $0 == 7 ? 0 : $0 })
        dayIsWildcard = fields[2].hasPrefix("*")
        weekdayIsWildcard = fields[4].hasPrefix("*")
    }

    private static func field(_ text: String, _ range: ClosedRange<Int>) -> Set<Int>? {
        var out = Set<Int>()
        for part in text.split(separator: ",", omittingEmptySubsequences: false) {
            let pieces = part.split(separator: "/", omittingEmptySubsequences: false)
            guard pieces.count <= 2, let base = pieces.first, !base.isEmpty else { return nil }
            var step = 1
            if pieces.count == 2 {
                guard let value = Int(pieces[1]), value > 0 else { return nil }
                step = value
            }
            var low: Int, high: Int
            if base == "*" {
                (low, high) = (range.lowerBound, range.upperBound)
            } else if base.contains("-") {
                let ends = base.split(separator: "-", omittingEmptySubsequences: false)
                guard ends.count == 2, let first = Int(ends[0]), let last = Int(ends[1]), first <= last else { return nil }
                (low, high) = (first, last)
            } else {
                guard let value = Int(base) else { return nil }
                // "5/15" means from 5 to the end, every 15.
                (low, high) = (value, pieces.count == 2 ? range.upperBound : value)
            }
            guard range.contains(low), range.contains(high) else { return nil }
            out.formUnion(stride(from: low, through: high, by: step))
        }
        return out.isEmpty ? nil : out
    }

    /// Does this calendar day match? When both day fields are restricted, either one matching is enough.
    func matchesDay(day: Int, month: Int, weekday: Int) -> Bool {
        guard months.contains(month) else { return false }
        let dayOK = days.contains(day)
        let weekdayOK = weekdays.contains(weekday)
        if dayIsWildcard && weekdayIsWildcard { return true }
        if dayIsWildcard { return weekdayOK }
        if weekdayIsWildcard { return dayOK }
        return dayOK || weekdayOK
    }
}

enum WFScheduleMath {
    /// "07:00" → (7, 0). Nil when it is not a 24-hour time.
    static func parseTime(_ text: String) -> (hour: Int, minute: Int)? {
        let parts = text.split(separator: ":")
        guard parts.count == 2, let hour = Int(parts[0]), let minute = Int(parts[1]),
              (0...23).contains(hour), (0...59).contains(minute) else { return nil }
        return (hour, minute)
    }

    /// Why a schedule cannot run, or nil when it is fine. Shown in the editor.
    static func problem(_ schedule: WFSchedule) -> String? {
        switch schedule.kind {
        case .interval:
            return (5...10_080).contains(schedule.everyMinutes) ? nil : "Choose between 5 minutes and 7 days."
        case .daily:
            return parseTime(schedule.time) == nil ? "Enter the time as HH:mm, for example 07:00." : nil
        case .weekly:
            if parseTime(schedule.time) == nil { return "Enter the time as HH:mm, for example 07:00." }
            return schedule.weekdays.contains(where: (1...7).contains) ? nil : "Pick at least one day."
        case .cron:
            return WFCron(schedule.cron) == nil ? "Enter five cron fields, for example 0 9 * * 1-5." : nil
        }
    }

    /// The first run strictly after `after`. Nil when the schedule is not valid.
    static func nextRun(_ schedule: WFSchedule, after: Date, calendar: Calendar = .current) -> Date? {
        guard problem(schedule) == nil else { return nil }
        switch schedule.kind {
        case .interval:
            let step = TimeInterval(schedule.everyMinutes * 60)
            let candidate = (schedule.lastRunAt ?? after).addingTimeInterval(step)
            return candidate > after ? candidate : after.addingTimeInterval(1)
        case .daily:
            guard let time = parseTime(schedule.time) else { return nil }
            return nextDay(after: after, calendar: calendar, hours: [time.hour], minutes: [time.minute]) { _, _, _ in true }
        case .weekly:
            guard let time = parseTime(schedule.time) else { return nil }
            // Calendar weekday: Sunday = 1 … Saturday = 7. The team file uses Monday = 1 … Sunday = 7.
            let wanted = Set(schedule.weekdays.map { $0 == 7 ? 0 : $0 })
            return nextDay(after: after, calendar: calendar, hours: [time.hour], minutes: [time.minute]) { _, _, weekday in
                wanted.contains(weekday)
            }
        case .cron:
            guard let cron = WFCron(schedule.cron) else { return nil }
            return nextDay(after: after, calendar: calendar, hours: cron.hours.sorted(), minutes: cron.minutes.sorted(),
                           matches: cron.matchesDay)
        }
    }

    /// Walks forward a day at a time (at most 5 years) and returns the first listed time after `after`
    /// on a day that matches. `matches` gets day of month, month and weekday (0 = Sunday).
    private static func nextDay(after: Date, calendar: Calendar, hours: [Int], minutes: [Int],
                                matches: (_ day: Int, _ month: Int, _ weekday: Int) -> Bool) -> Date? {
        var day = calendar.startOfDay(for: after)
        for _ in 0..<(366 * 5) {
            let parts = calendar.dateComponents([.year, .month, .day, .weekday], from: day)
            if let dayNumber = parts.day, let month = parts.month, let weekday = parts.weekday,
               matches(dayNumber, month, weekday - 1) {
                for hour in hours {
                    for minute in minutes {
                        var wanted = DateComponents()
                        wanted.year = parts.year
                        wanted.month = month
                        wanted.day = dayNumber
                        wanted.hour = hour
                        wanted.minute = minute
                        if let date = calendar.date(from: wanted), date > after { return date }
                    }
                }
            }
            guard let next = calendar.date(byAdding: .day, value: 1, to: day) else { return nil }
            day = next
        }
        return nil
    }

    /// Due when the first run after its last run (or after the app first saw it) has passed.
    static func isDue(_ schedule: WFSchedule, firstSeen: Date, now: Date, calendar: Calendar = .current) -> Bool {
        guard schedule.enabled, let next = nextRun(schedule, after: schedule.lastRunAt ?? firstSeen, calendar: calendar) else {
            return false
        }
        return next <= now
    }
}
