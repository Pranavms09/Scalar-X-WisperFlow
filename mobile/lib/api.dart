// Otter backend access for the Flutter waiter app: REST calls, the live socket and sign-in.
// Sign-in uses the Firebase Auth REST API with the public web API key the server publishes at
// /api/config, so the app needs no google-services.json and works with whatever project the
// Worker is configured for. Auth off on the server = open demo mode, as on the website.
import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/io.dart';

import 'waiter.dart';

/// The Otter Worker this build talks to. Override: flutter build apk --dart-define=API_BASE=https://…
const apiBase = String.fromEnvironment('API_BASE', defaultValue: 'https://otter.pranavms4848.workers.dev');

const _identity = 'https://identitytoolkit.googleapis.com/v1/accounts';
const _secureToken = 'https://securetoken.googleapis.com/v1/token';

// Firebase REST error codes, in the same words as the website's sign-in card.
const _authErrors = {
  'INVALID_LOGIN_CREDENTIALS': 'Wrong email or password',
  'INVALID_PASSWORD': 'Wrong email or password',
  'EMAIL_NOT_FOUND': 'Wrong email or password',
  'INVALID_EMAIL': 'That email address is not valid',
  'EMAIL_EXISTS': 'Account exists. Sign in instead',
  'WEAK_PASSWORD': 'Password needs at least 6 characters',
  'TOO_MANY_ATTEMPTS_TRY_LATER': 'Too many attempts. Try again later',
  'USER_DISABLED': 'This account is turned off. Ask the manager',
  'OPERATION_NOT_ALLOWED': 'Email sign-in is not enabled for this restaurant',
};

class Api {
  Map<String, dynamic> config = {};
  String? _idToken;
  String? _refreshToken;
  DateTime _expires = DateTime.fromMillisecondsSinceEpoch(0);
  String? email;

  bool get authEnabled => (config['auth'] as Map?)?['enabled'] == true;
  String get _apiKey => (config['auth'] as Map)['apiKey'] as String;
  bool get signedIn => _refreshToken != null;

  Future<dynamic> _send(Future<http.Response> Function() request) async {
    final http.Response res;
    try {
      res = await request().timeout(const Duration(seconds: 20));
    } on SocketException {
      throw OfflineException();
    } on http.ClientException {
      throw OfflineException();
    } on TimeoutException {
      throw OfflineException();
    }
    final dynamic data = res.body.isEmpty ? null : jsonDecode(res.body);
    if (res.statusCode >= 400) {
      final error = data is Map ? data['error'] : null;
      // Otter sends {error: "text"}; Firebase sends {error: {message: "CODE : detail"}}.
      final text = error is Map ? (error['message'] as String? ?? '') : (error as String? ?? 'Request failed (${res.statusCode})');
      throw ApiException(res.statusCode, text);
    }
    return data;
  }

  /// Loads /api/config and any saved sign-in. Call once at start.
  Future<void> init() async {
    config = Map<String, dynamic>.from(await _send(() => http.get(Uri.parse('$apiBase/api/config'))) as Map);
    final prefs = await SharedPreferences.getInstance();
    _refreshToken = authEnabled ? prefs.getString('refreshToken') : null;
    email = prefs.getString('email');
  }

  /// A fresh Firebase ID token, or null in demo mode.
  Future<String?> token() async {
    if (_refreshToken == null) return null;
    if (_idToken != null && DateTime.now().isBefore(_expires)) return _idToken;
    final data = await _send(() => http.post(Uri.parse('$_secureToken?key=$_apiKey'),
        body: {'grant_type': 'refresh_token', 'refresh_token': _refreshToken!})) as Map;
    _idToken = data['id_token'] as String;
    _refreshToken = data['refresh_token'] as String;
    _expires = DateTime.now().add(Duration(seconds: int.parse(data['expires_in'] as String) - 60));
    return _idToken;
  }

  /// Otter API call: GET without a body, POST with one.
  Future<dynamic> call(String path, [Map<String, dynamic>? body]) async {
    final t = await token();
    final headers = {'content-type': 'application/json', if (t != null) 'Authorization': 'Bearer $t'};
    final uri = Uri.parse('$apiBase$path');
    return _send(() => body == null ? http.get(uri, headers: headers) : http.post(uri, headers: headers, body: jsonEncode(body)));
  }

  Future<Map> _identityCall(String action, Map<String, dynamic> body) async {
    try {
      return await _send(() => http.post(Uri.parse('$_identity:$action?key=$_apiKey'),
          headers: {'content-type': 'application/json'}, body: jsonEncode(body))) as Map;
    } on ApiException catch (e) {
      final code = e.message.split(' ').first;
      throw ApiException(e.status, _authErrors[code] ?? 'Sign-in failed ($code)');
    }
  }

  /// Email/password sign-in or sign-up. Unverified addresses get a verification link and are
  /// not signed in, because the server rejects them (anyone could register someone else's email).
  Future<void> signIn(String address, String password, {bool create = false}) async {
    final data = await _identityCall(create ? 'signUp' : 'signInWithPassword',
        {'email': address, 'password': password, 'returnSecureToken': true});
    final idToken = data['idToken'] as String;
    final users = (await _identityCall('lookup', {'idToken': idToken}))['users'] as List;
    if ((users.first as Map)['emailVerified'] != true) {
      await _identityCall('sendOobCode', {'requestType': 'VERIFY_EMAIL', 'idToken': idToken});
      throw ApiException(403, 'We sent a link to $address. Open it, then sign in.');
    }
    _idToken = idToken;
    _refreshToken = data['refreshToken'] as String;
    _expires = DateTime.now().add(Duration(seconds: int.parse(data['expiresIn'] as String) - 60));
    email = data['email'] as String? ?? address;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('refreshToken', _refreshToken!);
    await prefs.setString('email', email!);
  }

  Future<void> resetPassword(String address) =>
      _identityCall('sendOobCode', {'requestType': 'PASSWORD_RESET', 'email': address});

  Future<void> signOut() async {
    _idToken = null;
    _refreshToken = null;
    email = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('refreshToken');
    await prefs.remove('email');
  }

  /// Whether this account may take orders. A body with no transcript passes the waiter check
  /// and is then rejected with 400 before any database work, as on the website.
  Future<String?> accessProblem() async {
    try {
      await call('/api/parse', {});
      return null;
    } on ApiException catch (e) {
      return e.status == 400 ? null : e.message;
    }
  }

  /// Live order events with reconnect; [onLive] reports the connection state.
  /// Returns a function that closes the socket for good.
  void Function() live(void Function(Map event) onEvent, void Function(bool online) onLive) {
    var closed = false;
    var delay = 1;
    IOWebSocketChannel? channel;
    Timer? ping;

    Future<void> connect() async {
      if (closed) return;
      try {
        final t = await token();
        final ws = 'ws${apiBase.substring(4)}/api/ws';
        // Token as a subprotocol ("otter, <token>"), which the Worker reads; never in the URL.
        channel = IOWebSocketChannel.connect(Uri.parse(ws), protocols: t == null ? null : ['otter', t]);
        await channel!.ready;
        delay = 1;
        onLive(true);
        onEvent({'type': 'snapshot'});
        ping = Timer.periodic(const Duration(seconds: 30), (_) => channel?.sink.add('ping'));
        await for (final m in channel!.stream) {
          if (m == 'pong') continue;
          try {
            onEvent(jsonDecode(m as String) as Map);
          } catch (_) {
            // Ignore malformed frames.
          }
        }
      } catch (_) {
        // Falls through to the reconnect below.
      }
      ping?.cancel();
      onLive(false);
      if (closed) return;
      await Future<void>.delayed(Duration(seconds: delay));
      delay = delay * 2 > 10 ? 10 : delay * 2;
      unawaited(connect());
    }

    unawaited(connect());
    return () {
      closed = true;
      ping?.cancel();
      channel?.sink.close();
    };
  }
}
