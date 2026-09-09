import SwiftUI

// Pantry Dusk — the app's color system. Dark-committed: the root view pins
// `.preferredColorScheme(.dark)` and each Color Set in Assets.xcassets has a
// single "Any Appearance" value, so there is no light variant to maintain.
//
// Values are documented here for reference; the source of truth is the Color Set
// of the same name in Assets.xcassets. To retune a hue, edit the Color Set — no
// code change needed.
enum Theme {

    // MARK: - Neutrals (warm grey, faint violet bias)
    static let background    = Color("background")     // #24242B — app canvas
    static let surface       = Color("surface")        // #2E2E37 — cards, list rows
    static let surfaceRaised = Color("surfaceRaised")  // #3A3A45 — inputs, sheets, menus
    static let hairline      = Color("hairline")       // #4A4A57 — dividers, borders

    static let textPrimary   = Color("textPrimary")    // #F3F2F6 — headings, key values
    static let textSecondary = Color("textSecondary")  // #B7B6C4 — body copy
    static let textMuted     = Color("textMuted")      // #8E8D9C — captions, metadata, placeholders

    // MARK: - Accent
    static let accent   = Color("purple")              // #C4B2F0 — primary actions, selection, links
    static let onAccent = Color("onAccent")            // #2A2340 — text/icons on top of `accent`

    // MARK: - Semantic (roles, not hues — never doubles as the accent)
    static let success = Color("green")                // #A9E4C4 — fresh, purchased, target met
    static let warning = Color("yellow")               // #F0DFA6 — use soon, near budget, missing price
    static let info    = Color("blue")                 // #A9D0F5 — neutral status, under budget
    static let danger  = Color("coral")                // #F2A9A1 — expired, over budget, delete, failure

    // MARK: - Pastels by name (for when a specific hue is meant, not a role)
    static let pink   = Color("pink")                  // #F2B3D0 — calories / totals, recipe tags
    static let purple = Color("purple")                // #C4B2F0
    static let green  = Color("green")                 // #A9E4C4
    static let yellow = Color("yellow")                // #F0DFA6
    static let blue   = Color("blue")                  // #A9D0F5

    /// Categorical order for charts, macro bars, and weekday chips.
    static let categories: [Color] = [blue, purple, pink, green, yellow]
}

extension View {
    /// Fills the available space with the Pantry Dusk ground. Handy for
    /// placeholder screens now, and for real screens that want an explicit
    /// full-bleed background later.
    func pantryDuskBackground() -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Theme.background)
    }
}
