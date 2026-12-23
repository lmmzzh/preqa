import SwiftUI

@main
struct PocketDemo: App {
    var body: some Scene {
        WindowGroup {
            NavigationStack {
                List {
                    NavigationLink("Settings") {
                        List { Text("Reading preferences") }
                            .navigationTitle("Settings")
                    }
                }.navigationTitle("Library")
            }
        }
    }
}
