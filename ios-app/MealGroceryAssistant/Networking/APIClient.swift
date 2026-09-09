import Foundation

// =============================================================================
// APIClient — one method per backend endpoint (docs/backend-api.md).
//
// S2: all 27 methods are implemented on top of the shared plumbing below
// (URLSession async/await, JSON coding, RFC 9457 error mapping). Verify each
// once against a running backend (`docker compose up --build`, :8080) — e.g.
// from a throwaway `.task { }` — before wiring the screens in S4+.
//
// Deliberately NOT done here:
//  - No `APIClientProtocol`. The class is init-injectable (baseURL / session);
//    extract a protocol later if a view-model test needs a fake — it's mechanical.
//  - No XCTest target (would need a project.pbxproj change). Smoke-test ad hoc.
//  - No retry. A 502 (USDA down / rate-limited) surfaces as `.upstreamNutrition`
//    and the UI offers "try again".
//
// S1 decisions, as implemented here:
//  - Base URL: `APIConfiguration.baseURL` (Info.plist `API_BASE_URL` override →
//    localhost on Simulator → editable device fallback constant).
//  - Transport: URLSession async/await, one shared session.
//  - Decoding: date-only JSON fields decode to `Date` via a fixed `yyyy-MM-dd`
//    strategy (see `JSONCoding`); Java `LocalDateTime` timestamps stay `String`
//    on the models (offset-less wall-clock — don't force them into `Date`).
//  - Money: Java `BigDecimal` → Swift `Decimal` everywhere. Round to 2 dp for
//    display (JSONDecoder routes `Decimal` through `Double`, so a raw value can
//    carry tiny error).
//  - Errors: `APIError` + `ProblemDetail` below. RFC 9457 status mapping is
//    404 → .notFound, 400 → .badRequest, 502 → .upstreamNutrition, other non-2xx
//    → .server / .unexpectedStatus.
//  - Query dates: date params are `Date`; this client formats them
//    (`yyyy-MM-dd`, or `yyyy-MM-dd'T'HH:mm:ss` for /nutrition/summary).
//
// Special cases handled:
//  - POST /api/receipts/upload → 202 + plain-text body (not JSON), fire-and-forget.
//  - GET /api/recipes/search never errors when ml-service is down — it silently
//    returns the default ordering, so there's nothing extra to do client-side.
// =============================================================================

// MARK: - Configuration

enum APIConfiguration {

    /// Resolved base URL for the backend REST API.
    static let baseURL: URL = resolve()

    /// Single-tenant: the user-scoped endpoints (nutrition summary, spending,
    /// dashboard, nutrition log) all use this id. Revisit if auth is ever added.
    static let currentUserId = 1

    /// On-device testing: set this to your Mac's LAN IP (System Settings ▸
    /// Network), with the device on the same Wi-Fi. The Simulator ignores this
    /// and uses localhost. For a real deployment, prefer setting the Info.plist
    /// key `API_BASE_URL` (e.g. from an .xcconfig user-defined build setting).
    private static let deviceFallbackBaseURL = URL(string: "http://192.168.1.2:8080")!

    private static func resolve() -> URL {
        if let raw = Bundle.main.object(forInfoDictionaryKey: "API_BASE_URL") as? String,
           !raw.isEmpty,
           let url = URL(string: raw) {
            return url
        }
        #if targetEnvironment(simulator)
        return URL(string: "http://localhost:8080")!
        #else
        return deviceFallbackBaseURL
        #endif
    }
}

// MARK: - Backend date formats

/// Fixed formatters matching what Spring Boot emits (JavaTimeModule, no
/// `WRITE_DATES_AS_TIMESTAMPS`). POSIX locale + UTC so parsing is stable
/// regardless of device settings.
enum BackendDateFormats {

    /// Java `LocalDate` — e.g. `2026-09-09`. Used for date-only model fields
    /// and for `yyyy-MM-dd` query params.
    static let localDate = fixed("yyyy-MM-dd")

    /// Java `LocalDateTime` (offset-less) — e.g. `2026-09-09T12:34:56`. Used to
    /// build the `/api/nutrition/summary` `from` / `to` query params. Incoming
    /// timestamp fields are kept as `String` on the models; parse them with this
    /// if a screen ever needs a `Date` (note: fractional seconds are possible and
    /// this formatter does not accept them — add a `.SSS` variant if you hit one).
    static let localDateTime = fixed("yyyy-MM-dd'T'HH:mm:ss")

    private static func fixed(_ format: String) -> DateFormatter {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = format
        return f
    }
}

// MARK: - JSON coding

enum JSONCoding {

    /// Decoder for all response bodies. Date-only fields (`InventoryItem.expiryDate`,
    /// `Receipt.receiptDate`, `DailyNutritionSummary.date`,
    /// `MealPlanResponse.weekStartDate`, `MealPlanResponse.PlannedSlot.date`)
    /// decode from `yyyy-MM-dd`. Keys are already lowerCamelCase, so no key strategy.
    static func makeDecoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let raw = try decoder.singleValueContainer().decode(String.self)
            if let date = BackendDateFormats.localDate.date(from: raw) {
                return date
            }
            throw DecodingError.dataCorrupted(.init(
                codingPath: decoder.codingPath,
                debugDescription: "Expected a yyyy-MM-dd date, got \"\(raw)\""))
        }
        return decoder
    }

    /// Encoder for request bodies. `Date` fields on request DTOs
    /// (`MealPlanRequest.weekStartDate`, `SelectPlanRequest.weekStartDate`)
    /// encode as `yyyy-MM-dd`.
    static func makeEncoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(BackendDateFormats.localDate.string(from: date))
        }
        return encoder
    }
}

// MARK: - Errors

/// RFC 9457 `application/problem+json` body returned by `GlobalExceptionHandler`.
struct ProblemDetail: Codable, Sendable, Equatable {
    let type: String?
    let title: String?
    let status: Int?
    let detail: String?
    let instance: String?
}

/// Every failure `APIClient` can surface. `errorDescription` is user-facing
/// (view models can show it directly), preferring the server's `detail`.
enum APIError: Error, LocalizedError {
    case invalidURL
    case encoding(Error)
    case transport(URLError)
    case decoding(DecodingError)
    case notFound(ProblemDetail?)          // HTTP 404
    case badRequest(ProblemDetail?)        // HTTP 400
    case upstreamNutrition(ProblemDetail?) // HTTP 502 (USDA 5xx / rate limit)
    case server(status: Int, ProblemDetail?) // HTTP 500 and other 5xx
    case unexpectedStatus(Int, body: String?) // anything else non-2xx

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Couldn't build the request URL."
        case .encoding(let error):
            return "Failed to encode the request: \(error.localizedDescription)"
        case .transport(let error):
            return error.localizedDescription
        case .decoding:
            return "The server response didn't match what the app expected."
        case .notFound(let problem):
            return problem?.detail ?? problem?.title ?? "Not found."
        case .badRequest(let problem):
            return problem?.detail ?? problem?.title ?? "The request was rejected."
        case .upstreamNutrition(let problem):
            return problem?.detail ?? problem?.title ?? "The nutrition service is unavailable. Try again shortly."
        case .server(_, let problem):
            return problem?.detail ?? problem?.title ?? "The server ran into a problem."
        case .unexpectedStatus(let code, _):
            return "Unexpected response (HTTP \(code))."
        }
    }
}

// MARK: - Client

final class APIClient {

    private let baseURL: URL
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    init(baseURL: URL = APIConfiguration.baseURL,
         session: URLSession? = nil) {
        self.baseURL = baseURL
        self.session = session ?? APIClient.makeSession()
        self.decoder = JSONCoding.makeDecoder()
        self.encoder = JSONCoding.makeEncoder()
    }

    private static func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 30
        configuration.timeoutIntervalForResource = 60
        // TODO(auth): no auth today. If it's added, attach the bearer token here
        //             (or per-request in the request builder below).
        return URLSession(configuration: configuration)
    }

    // MARK: Request plumbing

    private enum HTTPMethod: String {
        case get = "GET", post = "POST", put = "PUT", patch = "PATCH"
    }

    private func makeURL(_ path: String, _ query: [URLQueryItem]) throws -> URL {
        let relative = path.hasPrefix("/") ? String(path.dropFirst()) : path
        guard let resolved = URL(string: relative, relativeTo: baseURL),
              var components = URLComponents(url: resolved, resolvingAgainstBaseURL: true) else {
            throw APIError.invalidURL
        }
        if !query.isEmpty { components.queryItems = query }
        guard let url = components.url else { throw APIError.invalidURL }
        return url
    }

    private func makeRequest(_ method: HTTPMethod,
                             _ path: String,
                             query: [URLQueryItem] = [],
                             body: (any Encodable)? = nil) throws -> URLRequest {
        var request = URLRequest(url: try makeURL(path, query))
        request.httpMethod = method.rawValue
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            do {
                request.httpBody = try encoder.encode(body)
            } catch {
                throw APIError.encoding(error)
            }
        }
        return request
    }

    /// Runs the request, maps transport + non-2xx failures to `APIError`,
    /// returns the raw body on success.
    @discardableResult
    private func execute(_ request: URLRequest) async throws -> Data {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError {
            throw APIError.transport(error)
        }
        guard let http = response as? HTTPURLResponse else {
            throw APIError.unexpectedStatus(-1, body: nil)
        }
        #if DEBUG
        print("[APIClient] \(request.httpMethod ?? "?") \(request.url?.path ?? "?") → \(http.statusCode)")
        #endif
        guard (200..<300).contains(http.statusCode) else {
            throw mapError(status: http.statusCode, data: data)
        }
        return data
    }

    private func mapError(status: Int, data: Data) -> APIError {
        let problem = try? decoder.decode(ProblemDetail.self, from: data)
        switch status {
        case 400: return .badRequest(problem)
        case 404: return .notFound(problem)
        case 502: return .upstreamNutrition(problem)
        case 500...599: return .server(status: status, problem)
        default:
            let text = String(data: data, encoding: .utf8)
            return .unexpectedStatus(status, body: (text?.isEmpty ?? true) ? nil : text)
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws -> T {
        do {
            return try decoder.decode(T.self, from: data)
        } catch let error as DecodingError {
            throw APIError.decoding(error)
        }
    }

    /// JSON (or nothing) in, JSON out.
    private func send<Response: Decodable>(_ method: HTTPMethod,
                                           _ path: String,
                                           query: [URLQueryItem] = [],
                                           body: (any Encodable)? = nil,
                                           as type: Response.Type) async throws -> Response {
        let data = try await execute(try makeRequest(method, path, query: query, body: body))
        return try decode(Response.self, from: data)
    }

    /// JSON (or nothing) in, no response body (e.g. 201 + empty).
    private func send(_ method: HTTPMethod,
                      _ path: String,
                      query: [URLQueryItem] = [],
                      body: (any Encodable)? = nil) async throws {
        _ = try await execute(try makeRequest(method, path, query: query, body: body))
    }

    /// Multipart `file` upload (image bytes).
    private func uploadMultipart(_ path: String, fileData: Data, contentType: String) throws -> URLRequest {
        var request = try makeRequest(.post, path)
        let boundary = "Boundary-\(UUID().uuidString)"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        let filename = "upload.\(Self.fileExtension(for: contentType))"
        var body = Data()
        body.appendString("--\(boundary)\r\n")
        body.appendString("Content-Disposition: form-data; name=\"file\"; filename=\"\(filename)\"\r\n")
        body.appendString("Content-Type: \(contentType)\r\n\r\n")
        body.append(fileData)
        body.appendString("\r\n--\(boundary)--\r\n")
        request.httpBody = body
        return request
    }

    private static func fileExtension(for contentType: String) -> String {
        switch contentType.lowercased() {
        case "image/png": return "png"
        case "image/heic", "image/heif": return "heic"
        case "image/webp": return "webp"
        default: return "jpg"
        }
    }

    // MARK: - Receipts

    /// POST /api/receipts/upload
    /// Multipart form, single part named `file` = the receipt image bytes.
    /// Response: 202 Accepted + a plain-text `String` message. Fire-and-forget —
    /// OCR/parse/save happen in the background and there is NO status endpoint.
    /// An unreadable file is 400.
    func uploadReceipt(imageData: Data, contentType: String) async throws -> String {
        let data = try await execute(try uploadMultipart("/api/receipts/upload",
                                                         fileData: imageData, contentType: contentType))
        return String(data: data, encoding: .utf8) ?? ""
    }

    // MARK: - Inventory

    /// GET /api/inventory  ->  [InventoryItem]
    func getInventory() async throws -> [InventoryItem] {
        try await send(.get, "/api/inventory", as: [InventoryItem].self)
    }

    /// POST /api/inventory   body: ItemRequest   ->  InventoryItem   (201)
    func addInventoryItem(_ body: ItemRequest) async throws -> InventoryItem {
        try await send(.post, "/api/inventory", body: body, as: InventoryItem.self)
    }

    // MARK: - Nutrition

    /// POST /api/nutrition/log   body: LogMealRequest   ->  201, empty body
    func logMeal(_ body: LogMealRequest) async throws {
        try await send(.post, "/api/nutrition/log", body: body)
    }

    /// POST /api/nutrition/log-recipe   body: LogRecipeRequest   ->  201, empty body
    /// Server writes one nutrition_log row per recipe ingredient (no userId).
    func logRecipe(_ body: LogRecipeRequest) async throws {
        try await send(.post, "/api/nutrition/log-recipe", body: body)
    }

    /// GET /api/nutrition/summary?userId=&from=&to=
    /// `from` / `to` map to Java `LocalDateTime`, sent as `yyyy-MM-dd'T'HH:mm:ss`.
    /// ->  NutritionSummaryResponse
    func getNutritionSummary(userId: Int, from: Date, to: Date) async throws -> NutritionSummaryResponse {
        try await send(.get, "/api/nutrition/summary", query: [
            URLQueryItem(name: "userId", value: String(userId)),
            URLQueryItem(name: "from", value: BackendDateFormats.localDateTime.string(from: from)),
            URLQueryItem(name: "to", value: BackendDateFormats.localDateTime.string(from: to)),
        ], as: NutritionSummaryResponse.self)
    }

    /// GET /api/nutrition/calendar?start=&end=
    /// `start` / `end` map to Java `LocalDate`, sent as `yyyy-MM-dd`. NO userId param.
    /// ->  [DailyNutritionSummary]   (one per calendar day in range, zero-log days included)
    func getNutritionCalendar(start: Date, end: Date) async throws -> [DailyNutritionSummary] {
        try await send(.get, "/api/nutrition/calendar", query: [
            URLQueryItem(name: "start", value: BackendDateFormats.localDate.string(from: start)),
            URLQueryItem(name: "end", value: BackendDateFormats.localDate.string(from: end)),
        ], as: [DailyNutritionSummary].self)
    }

    // MARK: - Spending

    /// GET /api/spending/summary?userId=&from=&to=   (`from` / `to` = `yyyy-MM-dd`)
    /// ->  SpendingSummaryResponse
    func getSpendingSummary(userId: Int, from: Date, to: Date) async throws -> SpendingSummaryResponse {
        try await send(.get, "/api/spending/summary", query: [
            URLQueryItem(name: "userId", value: String(userId)),
            URLQueryItem(name: "from", value: BackendDateFormats.localDate.string(from: from)),
            URLQueryItem(name: "to", value: BackendDateFormats.localDate.string(from: to)),
        ], as: SpendingSummaryResponse.self)
    }

    // MARK: - Dashboard

    /// GET /api/dashboard/summary?userId=&from=&to=   (`from` / `to` = `yyyy-MM-dd`)
    /// ->  DashboardSummaryResponse
    func getDashboardSummary(userId: Int, from: Date, to: Date) async throws -> DashboardSummaryResponse {
        try await send(.get, "/api/dashboard/summary", query: [
            URLQueryItem(name: "userId", value: String(userId)),
            URLQueryItem(name: "from", value: BackendDateFormats.localDate.string(from: from)),
            URLQueryItem(name: "to", value: BackendDateFormats.localDate.string(from: to)),
        ], as: DashboardSummaryResponse.self)
    }

    // MARK: - Preferences

    /// GET /api/preferences  ->  UserPreference  (server returns defaults if no row exists)
    func getPreferences() async throws -> UserPreference {
        try await send(.get, "/api/preferences", as: UserPreference.self)
    }

    /// PUT /api/preferences   body: UserPreference   ->  UserPreference
    /// Upserts the single row (always id = 1). A body omitting `mealPrepBatchSize`
    /// keeps the stored value — decide server-side-omit vs send-current in the caller.
    func updatePreferences(_ body: UserPreference) async throws -> UserPreference {
        try await send(.put, "/api/preferences", body: body, as: UserPreference.self)
    }

    // MARK: - Recipes

    /// GET /api/recipes/search?ingredients=egg&ingredients=milk[&rankBy=mealHistory]
    /// Repeated `ingredients` query param. Optional `rankBy` ("mealHistory" or nil).
    /// ->  RecipeSearchResponse   (only recipes fully covered by `ingredients`)
    func searchRecipes(ingredients: [String], rankBy: String?) async throws -> RecipeSearchResponse {
        var query = ingredients.map { URLQueryItem(name: "ingredients", value: $0) }
        if let rankBy {
            query.append(URLQueryItem(name: "rankBy", value: rankBy))
        }
        return try await send(.get, "/api/recipes/search", query: query, as: RecipeSearchResponse.self)
    }

    /// GET /api/recipes  ->  [RecipeDetailResponse]   (every recipe with its ingredients)
    func getRecipes() async throws -> [RecipeDetailResponse] {
        try await send(.get, "/api/recipes", as: [RecipeDetailResponse].self)
    }

    /// GET /api/recipes/{id}  ->  RecipeDetailResponse
    func getRecipe(id: Int) async throws -> RecipeDetailResponse {
        try await send(.get, "/api/recipes/\(id)", as: RecipeDetailResponse.self)
    }

    /// POST /api/recipes   body: RecipeUpsertRequest   ->  RecipeDetailResponse   (201)
    func createRecipe(_ body: RecipeUpsertRequest) async throws -> RecipeDetailResponse {
        try await send(.post, "/api/recipes", body: body, as: RecipeDetailResponse.self)
    }

    /// PUT /api/recipes/{id}   body: RecipeUpsertRequest   ->  RecipeDetailResponse
    /// The ingredient list REPLACES the recipe's existing ingredients wholesale.
    func updateRecipe(id: Int, _ body: RecipeUpsertRequest) async throws -> RecipeDetailResponse {
        try await send(.put, "/api/recipes/\(id)", body: body, as: RecipeDetailResponse.self)
    }

    // MARK: - Prices

    /// GET /api/prices  ->  [IngredientPrice]
    func getPrices() async throws -> [IngredientPrice] {
        try await send(.get, "/api/prices", as: [IngredientPrice].self)
    }

    /// POST /api/prices   body: AddPriceRequest   ->  IngredientPrice   (201)
    /// `pricingMode` must be `.perItem` or `.perKg` (server 400s on anything else).
    func addPrice(_ body: AddPriceRequest) async throws -> IngredientPrice {
        try await send(.post, "/api/prices", body: body, as: IngredientPrice.self)
    }

    /// POST /api/prices/from-photo
    /// Multipart form, single part named `file` = a shelf price-tag image.
    /// Synchronous: OCRs the tag, upserts the price, returns what it stored.
    /// ->  PriceTagPhotoResponse   (an unreadable file is 400)
    func addPriceFromPhoto(imageData: Data, contentType: String) async throws -> PriceTagPhotoResponse {
        let data = try await execute(try uploadMultipart("/api/prices/from-photo",
                                                         fileData: imageData, contentType: contentType))
        return try decode(PriceTagPhotoResponse.self, from: data)
    }

    // MARK: - Meal plans

    /// POST /api/mealplan/generate   body: MealPlanRequest   ->  MealPlanResponse   (201)
    func generateMealPlan(_ body: MealPlanRequest) async throws -> MealPlanResponse {
        try await send(.post, "/api/mealplan/generate", body: body, as: MealPlanResponse.self)
    }

    /// GET /api/mealplan  ->  [MealPlanResponse]   (plan history, newest first)
    func getMealPlanHistory() async throws -> [MealPlanResponse] {
        try await send(.get, "/api/mealplan", as: [MealPlanResponse].self)
    }

    /// GET /api/mealplan/{id}  ->  MealPlanResponse
    func getMealPlan(id: Int) async throws -> MealPlanResponse {
        try await send(.get, "/api/mealplan/\(id)", as: MealPlanResponse.self)
    }

    /// POST /api/mealplan/{planId}/slots/{slotId}/replace
    /// Optional body: SlotReplacementRequest (may be omitted entirely).
    /// ->  MealPlanResponse   (swaps one slot; marks any grocery list for the plan stale)
    func replaceMealPlanSlot(planId: Int, slotId: Int, body: SlotReplacementRequest?) async throws -> MealPlanResponse {
        try await send(.post, "/api/mealplan/\(planId)/slots/\(slotId)/replace",
                       body: body.map { $0 as any Encodable },
                       as: MealPlanResponse.self)
    }

    /// POST /api/mealplan/{planId}/select   body: SelectPlanRequest   ->  MealPlanResponse
    /// Clones this plan into a new SELECTED plan for the given week.
    func selectMealPlan(planId: Int, _ body: SelectPlanRequest) async throws -> MealPlanResponse {
        try await send(.post, "/api/mealplan/\(planId)/select", body: body, as: MealPlanResponse.self)
    }

    // MARK: - Grocery list

    /// POST /api/grocerylist/generate   body: GroceryListRequest   ->  GroceryListResponse   (201)
    /// Full-replaces any existing list for the plan (delete-then-insert).
    func generateGroceryList(_ body: GroceryListRequest) async throws -> GroceryListResponse {
        try await send(.post, "/api/grocerylist/generate", body: body, as: GroceryListResponse.self)
    }

    /// GET /api/grocerylist/{mealPlanId}  ->  GroceryListResponse
    /// `stale` = true if a slot was swapped since generation; `missingPrices` is
    /// recomputed each call.
    func getGroceryList(mealPlanId: Int) async throws -> GroceryListResponse {
        try await send(.get, "/api/grocerylist/\(mealPlanId)", as: GroceryListResponse.self)
    }

    /// PATCH /api/grocerylist/items/{itemId}?purchased=true|false  ->  GroceryListResponse
    /// Toggles the check-off state of one line and returns the refreshed list.
    func setGroceryListItemPurchased(itemId: Int, purchased: Bool) async throws -> GroceryListResponse {
        try await send(.patch, "/api/grocerylist/items/\(itemId)",
                       query: [URLQueryItem(name: "purchased", value: String(purchased))],
                       as: GroceryListResponse.self)
    }
}

// MARK: - Helpers

private extension Data {
    mutating func appendString(_ string: String) {
        if let data = string.data(using: .utf8) {
            append(data)
        }
    }
}
