import Foundation
import Security

enum CompanionError: LocalizedError {
    case storage, connection, rejected, invalid
    var errorDescription: String? {
        switch self {
        case .storage: return "The phone could not save the pairing in Keychain."
        case .connection: return "Check that Astral is running and both devices are connected to your tailnet."
        case .rejected: return "The PC refused this pairing. Check your key in Astral settings."
        case .invalid: return "Enter your PC’s https:// address ending in .ts.net and its pairing key."
        }
    }
}

enum Vault {
    static var item: [String:Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: Bundle.main.bundleIdentifier ?? "pl.acwa.astral",
         kSecAttrAccount as String: "paired-pc"]
    }

    static func read() -> Link? {
        var query = item
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data, let saved = try? JSONDecoder().decode(Link.self, from: data)
        else { return nil }
        return Link(saved.address, saved.key)
    }

    static func write(_ value: Link?) throws {
        if let value {
            let fields = [kSecValueData as String: try JSONEncoder().encode(value) as Any,
                          kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly as Any]
            var code = SecItemUpdate(item as CFDictionary, fields as CFDictionary)
            if code == errSecItemNotFound {
                code = SecItemAdd(item.merging(fields) { _, rhs in rhs } as CFDictionary, nil)
            }
            guard code == errSecSuccess else { throw CompanionError.storage }
        } else {
            let code = SecItemDelete(item as CFDictionary)
            guard code == errSecSuccess || code == errSecItemNotFound else { throw CompanionError.storage }
        }
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

extension Link {
    private func request(_ path: String, body: RequestBody? = nil) async throws -> Data {
        guard let url = URL(string: address + "/v1/astral/" + path) else { throw CompanionError.invalid }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: body == nil ? 10 : 90)
        request.setValue(key, forHTTPHeaderField: "X-Astral-Phone")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpShouldSetCookies = false
        let session = URLSession(configuration: config)
        defer { session.invalidateAndCancel() }
        let (data, response) = try await session.data(for: request, delegate: NoRedirect())
        guard let http = response as? HTTPURLResponse else { throw CompanionError.connection }
        if [401,403].contains(http.statusCode) { throw CompanionError.rejected }
        guard http.statusCode == 200 else { throw CompanionError.connection }
        return data
    }

    func verify() async throws {
        struct Status: Decodable { let paired: Bool }
        let data = try await request("phone")
        guard try JSONDecoder().decode(Status.self, from: data).paired else { throw CompanionError.rejected }
    }

    func ask(_ body: RequestBody) async throws -> Reply {
        let data = try await request("reply", body: body)
        return try JSONDecoder().decode(Reply.self, from: data)
    }
}

extension Link {
    func snapshot() async throws -> PCSnapshot {
        let data = try await request("stats")
        return try JSONDecoder().decode(PCSnapshot.self, from: data)
    }

    func history() async throws -> [PCHistory.Entry] {
        let data = try await request("history?limit=30")
        return try JSONDecoder().decode(PCHistory.self, from: data).entries
    }
}
