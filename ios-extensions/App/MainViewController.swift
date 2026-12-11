// Registriert das eigene Plugin. In Main.storyboard die Klasse des
// „Bridge View Controller“ auf MainViewController setzen (Identity Inspector).
// Target Membership: App.
import UIKit
import Capacitor

class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(SecondBrainNativePlugin())
    }
}

// Ab dem iOS-27-SDK beendet iOS Apps ohne Szenen beim Start. Das Fenster kommt aus Main.storyboard
// (Info.plist: UIApplicationSceneManifest, trägt `npm run sync` ein). Links gehen wie bisher an Capacitor.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // Kaltstart über einen Link (Widget, geteilte Notiz, Einladung)
        if let url = connectionOptions.urlContexts.first?.url { open(url) }
        for activity in connectionOptions.userActivities { forward(activity) }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts { open(context.url) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        forward(userActivity)
    }

    private func open(_ url: URL) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }

    private func forward(_ activity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
    }
}
