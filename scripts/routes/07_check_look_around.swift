// Finds which points along each route have Apple Look Around imagery.
// Build on a Mac: swiftc -O 07_check_look_around.swift -o /tmp/look
// Run: /tmp/look points.json result.json
//   points.json: [{"id": "marina-bay-loop", "pts": [[metresFromStart, lat, lng], ...]}]
//   result.json: {"marina-bay-loop": [[metres, lat, lng, 1 = imagery, 0 = none, -1 = request failed], ...]}
// Apple allows about 50 requests a minute, so this waits between them.
// src/features/running/data/routeViews.generated.json keeps up to six evenly spaced hits per route.
import MapKit

struct Route: Decodable { let id: String; let pts: [[Double]] }
let routes = try JSONDecoder().decode([Route].self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let out = URL(fileURLWithPath: CommandLine.arguments[2])
Task { @MainActor in
  var result: [String: [[Double]]] = [:]
  for route in routes {
    var rows: [[Double]] = []
    for p in route.pts {
      let request = MKLookAroundSceneRequest(coordinate: .init(latitude: p[1], longitude: p[2]))
      var found = -1.0
      for attempt in 1...4 {
        do { found = (try await request.scene) != nil ? 1 : 0; break } catch { try? await Task.sleep(for: .seconds(20 * attempt)) }
      }
      rows.append([p[0], p[1], p[2], found])
      try? await Task.sleep(for: .milliseconds(1250))
    }
    result[route.id] = rows
    print(route.id, rows.map { $0[3] == 1 ? "Y" : ($0[3] == 0 ? "-" : "E") }.joined())
  }
  try! JSONEncoder().encode(result).write(to: out)
  exit(0)
}
RunLoop.main.run()
