---
'@stream-io/stream-agents-react': patch
'@stream-io/stream-agents-react-native': patch
---

The docs of `popupSignIn` and `authSessionSignIn` say that the app policy has to list the return URL in `allowed_return_urls`. React Native: the example of `authSessionSignIn` uses a scheme in reverse domain form, such as `com.example.app`, since the router refuses one without a dot.
