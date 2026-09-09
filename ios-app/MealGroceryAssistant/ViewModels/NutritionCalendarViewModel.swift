import Foundation
import Combine

// Backs NutritionCalendarView: a per-day macro breakdown over a date range
// (GET /api/nutrition/calendar), optionally alongside the range roll-up
// (GET /api/nutrition/summary) and logging a meal (POST /api/nutrition/log).
//
// Reminder from the backend:
//  - /calendar takes `start` / `end` as ISO *dates*, NO userId, and returns one
//    entry per calendar day in range (zero-log days included as zero totals).
//  - /summary takes `userId` and `from` / `to` as ISO *date-times*.
//
// TODO(date params): decide whether this VM holds `Date` values and formats them
// for the API, or holds ISO strings directly. See APIClient TODO(query dates).
// TODO(concurrency): `@MainActor` recommended.

@MainActor
final class NutritionCalendarViewModel: ObservableObject {

    // MARK: - State
    @Published var days: [DailyNutritionSummary] = []
    @Published var rangeSummary: NutritionSummaryResponse?
    @Published var isLoading: Bool = false
    @Published var errorMessage: String?

    // Selected range. TODO: pick the type (Date vs ISO String) and sensible
    // defaults (e.g. the current month, or the last 7 days).
    @Published var startDate: Date = Date()
    @Published var endDate: Date = Date()

    // TODO: hold an APIClient. TODO: decide where the `userId` for /summary comes
    // from (hardcoded 1 for this single-user app? a preference? a constant).

    // MARK: - Actions

    func loadCalendar() async {
        // TODO: format startDate / endDate as ISO dates; call
        // APIClient.getNutritionCalendar(start:end:); assign `days`; handle errors;
        // toggle isLoading.
    }

    func loadRangeSummary() async {
        // TODO: format the range as ISO date-times; call
        // APIClient.getNutritionSummary(userId:from:to:); assign `rangeSummary`.
    }

    func logMeal(itemName: String, quantityGrams: Double, userId: Int) async {
        // TODO: build LogMealRequest; call APIClient.logMeal(_:); on success
        // re-run loadCalendar() (and loadRangeSummary() if shown) so the new
        // entry appears. Handle errors.
    }
}
