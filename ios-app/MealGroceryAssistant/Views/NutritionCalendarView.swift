import SwiftUI

// Screen: per-day macro breakdown over a date range, backed by NutritionCalendarViewModel.
//
// TODO: build the UI — a range picker (start / end), then either a calendar grid
//       or a list of `viewModel.days` (each a DailyNutritionSummary: date +
//       totals + `entries`). Zero-log days come back as zero totals — decide how
//       to render them. Optionally show `viewModel.rangeSummary` as a header
//       roll-up, and a "log a meal" entry point calling `viewModel.logMeal(...)`.
// TODO: load via `.task { await viewModel.loadCalendar() }`.

struct NutritionCalendarView: View {
    @StateObject private var viewModel = NutritionCalendarViewModel()

    var body: some View {
        Text("NutritionCalendarView — TODO")
            .foregroundStyle(Theme.textSecondary)
            .pantryDuskBackground()
            .navigationTitle("Nutrition")
    }
}
