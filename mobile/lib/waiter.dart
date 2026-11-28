// Waiter order logic, ported from public/w/main.js: pick a table, speak or type, review once, send.
// No Flutter widgets and no network code here: the server calls come in through [ApiCall],
// so the whole flow is unit-tested with a fake (test/waiter_test.dart).
import 'dart:math';

import 'package:flutter/foundation.dart';

typedef ApiCall = Future<dynamic> Function(String path, [Map<String, dynamic>? body]);

/// The server answered with an error; [message] is its `error` text.
class ApiException implements Exception {
  ApiException(this.status, this.message);
  final int status;
  final String message;
  @override
  String toString() => message;
}

/// The request never reached the server.
class OfflineException implements Exception {}

const maxQty = 50;
const maxOptions = 3;

// Intents that edit an open order go to /changes with this op; the rest go to /confirm.
const changeOp = {'remove': 'remove', 'set_qty': 'set_qty', 'modifier': 'set_modifiers'};

const titles = {
  'new_order': 'New order',
  'add_more': 'Add to table',
  'remove': 'Remove',
  'set_qty': 'Change quantity',
  'modifier': 'Change request',
};

const statusLabel = {
  'free': 'free',
  'sent': 'sent',
  'preparing': 'cooking',
  'ready': 'ready',
  'served': 'served',
  'paid': 'paid',
  'cancelled': 'cancelled',
};

const modLabels = {
  'LESS_SPICY': 'less spicy',
  'EXTRA_SPICY': 'extra spicy',
  'NO_ONION': 'no onion',
  'NO_GARLIC': 'no garlic',
  'JAIN': 'Jain',
  'HALF_PLATE': 'half plate',
  'LESS_SUGAR': 'less sugar',
  'NO_SUGAR': 'no sugar',
  'TAKEAWAY': 'parcel',
};

String modWord(String code) => modLabels[code] ?? code.toLowerCase().replaceAll('_', ' ');

class Msg {
  static const processing = 'Got it. Matching the menu…';
  static const notMenu = 'Not on the menu. Try again or type it.';
  static const offline = "Can't reach the server. Check the connection and try again.";
  static const confirmHint = 'Say "haan" or tap Send.';
  static const finishFirst = 'Finish this one first: say "haan" to send or "nahi" to discard.';
  static const nothingToSend = 'Nothing to send yet. Say the order first.';
  static const nothingToDiscard = 'Nothing to discard.';
  static const discarded = 'Discarded. Nothing was sent.';
  static const empty = 'List is empty, so it was closed.';
  static const noHear = "Couldn't hear clearly. Please say it again.";
}

/// ₹ with Indian digit grouping (1,23,456), like toLocaleString('en-IN').
String rupees(int paise) {
  final whole = (paise ~/ 100).toString();
  final frac = paise % 100;
  var head = whole.length > 3 ? whole.substring(0, whole.length - 3) : '';
  final tail = whole.length > 3 ? whole.substring(whole.length - 3) : whole;
  final groups = <String>[];
  while (head.length > 2) {
    groups.insert(0, head.substring(head.length - 2));
    head = head.substring(0, head.length - 2);
  }
  if (head.isNotEmpty) groups.insert(0, head);
  final grouped = [...groups, tail].join(',');
  return '₹$grouped${frac == 0 ? '' : '.${frac.toString().padLeft(2, '0')}'}';
}

String newId() {
  final r = Random.secure();
  return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
}

List<String> _strings(Object? list) => [for (final s in (list as List? ?? const [])) s as String];

class Item {
  Item(this.menuItemId, this.quantity, this.modifiers);
  final int menuItemId;
  int quantity;
  final List<String> modifiers;
  Map<String, dynamic> toJson() => {'menuItemId': menuItemId, 'quantity': quantity, 'modifiers': modifiers};
}

class Unclear {
  Unclear.fromJson(Map j)
      : text = j['text'] as String? ?? '',
        quantity = j['quantity'] as int? ?? 1,
        modifiers = _strings(j['modifiers']),
        options = [for (final o in (j['options'] as List? ?? const [])) o as int];
  final String text;
  final int quantity;
  final List<String> modifiers;
  final List<int> options;
}

class Draft {
  Draft({required this.intent, required this.op, required this.orderId, required this.table, required this.source})
      : clientId = newId();
  final String intent;
  final String? op;
  final int? orderId;
  final int? table;
  final String source;
  // One id per draft, kept across failed sends, so a resend can never duplicate the order.
  final String clientId;
  final items = <Item>[];
  final unclear = <Unclear>[];
  String get mode => op == null ? 'confirm' : 'changes';
  bool get hasContent => items.length + unclear.length > 0;
}

bool _sameMods(List<String> a, List<String> b) => ([...a]..sort()).join(',') == ([...b]..sort()).join(',');

class Waiter extends ChangeNotifier {
  Waiter(this.api);
  final ApiCall api;

  Map<int, Map<String, dynamic>> menu = {};
  List<Map<String, dynamic>> tables = [];
  int? table;
  Map<String, dynamic>? open;
  Draft? draft;
  String filter = 'all';
  bool busy = false;
  String status = '';
  String tone = '';
  String heard = '';

  /// Shown as a snackbar by the screen.
  void Function(String text, bool isError)? onToast;

  /// A table's food is ready: banner, buzz, chime.
  void Function(int table)? onReady;

  void say(String text, [String t = '']) {
    status = text;
    tone = t;
  }

  /// Status or heard-words update from outside (the mic), redrawn at once.
  void show({String? text, String t = '', String? words}) {
    if (text != null) say(text, t);
    if (words != null) heard = words;
    notifyListeners();
  }

  // ---- tables and open order ----

  Future<void> load() async {
    final items = await api('/api/menu') as List;
    menu = {for (final m in items) (m as Map)['id'] as int: Map<String, dynamic>.from(m)};
    await refreshTables();
    notifyListeners();
  }

  Future<void> refreshTables() async {
    tables = [for (final t in await api('/api/tables') as List) Map<String, dynamic>.from(t as Map)];
  }

  Map<String, dynamic>? tableInfo(int? n) {
    for (final t in tables) {
      if (t['number'] == n) return t;
    }
    return null;
  }

  Future<void> loadOpen() async {
    final id = tableInfo(table)?['orderId'];
    open = id == null ? null : Map<String, dynamic>.from(await api('/api/orders/$id') as Map);
  }

  Future<void> selectTable(int n) async {
    table = n;
    await loadOpen();
  }

  Future<void> tapTable(int n) async {
    try {
      await selectTable(n);
      draft != null ? hint() : say('');
    } catch (e) {
      say(_errorText(e), 'err');
    }
    notifyListeners();
  }

  List<Map<String, dynamic>> get activeLines => [
        for (final l in (open?['lines'] as List? ?? const []))
          if ((l as Map)['status'] == 'active') Map<String, dynamic>.from(l),
      ];

  /// How many of this dish are already on the selected table.
  int onTable(int menuItemId) => activeLines
      .where((l) => l['menuItemId'] == menuItemId)
      .fold(0, (sum, l) => sum + (l['quantity'] as int));

  List<Map<String, dynamic>> get shownTables =>
      tables.where((t) => filter == 'all' || t['status'] == filter || t['number'] == table).toList();

  int countFor(String f) => f == 'all' ? tables.length : tables.where((t) => t['status'] == f).length;

  // ---- the draft ----

  int draftTotal(Draft d) =>
      d.items.fold(0, (sum, i) => sum + ((menu[i.menuItemId]?['pricePaise'] as int?) ?? 0) * i.quantity);

  // Same dish with the same requests merges into one line instead of two.
  void addItem(Draft d, Item item) {
    Item? twin;
    if (d.mode == 'confirm') {
      for (final i in d.items) {
        if (i.menuItemId == item.menuItemId && _sameMods(i.modifiers, item.modifiers)) twin = i;
      }
    }
    if (twin != null) {
      twin.quantity = min(maxQty, twin.quantity + item.quantity);
    } else {
      d.items.add(Item(item.menuItemId, item.quantity, [...item.modifiers]));
    }
  }

  Item _line(Map l) => Item(l['menuItemId'] as int, l['quantity'] as int? ?? 1, _strings(l['modifiers']));

  Draft newDraft(Map r, String source) {
    final d = Draft(
      intent: r['intent'] as String? ?? 'new_order',
      op: changeOp[r['intent']],
      orderId: r['openOrderId'] as int?,
      table: r['table'] as int? ?? table,
      source: source,
    );
    d.unclear.addAll([for (final u in r['unclear'] as List? ?? const []) Unclear.fromJson(u as Map)]);
    for (final l in r['lines'] as List? ?? const []) {
      addItem(d, _line(l as Map));
    }
    return d;
  }

  int? get draftTable => draft == null ? null : (draft!.mode == 'changes' ? draft!.table : table);

  /// Why Send is off right now, or null when it can go.
  String? blockReason() {
    final d = draft;
    if (d == null) return Msg.nothingToSend;
    if (busy) return 'Sending…';
    if (d.unclear.isNotEmpty) return 'Choose a dish first.';
    if (d.items.isEmpty) return 'Nothing to send. Speak or type the order.';
    if (d.mode == 'confirm' && table == null) return 'Pick a table first.';
    return null;
  }

  void hint() {
    final reason = blockReason();
    if (reason != null) return say(reason, 'err');
    final d = draft!;
    final money = d.mode == 'confirm' ? '${d.intent == 'add_more' ? 'Adds' : 'Total'} ${rupees(draftTotal(d))}. ' : '';
    say(money + Msg.confirmHint);
  }

  void _afterEdit() {
    if (draft != null && !draft!.hasContent) {
      draft = null;
      say(Msg.empty);
    } else {
      hint();
    }
    notifyListeners();
  }

  void bump(Item item, int delta) {
    item.quantity = min(maxQty, max(1, item.quantity + delta));
    _afterEdit();
  }

  void drop(Item item) {
    draft!.items.remove(item);
    _afterEdit();
  }

  void pick(Unclear u, int? menuItemId) {
    final d = draft!;
    d.unclear.remove(u);
    if (menuItemId != null) addItem(d, Item(menuItemId, u.quantity, u.modifiers));
    _afterEdit();
  }

  void discard() {
    draft = null;
    say(Msg.discarded);
    notifyListeners();
  }

  Map<String, dynamic> opFor(Draft d, Item i) => switch (d.op) {
        'remove' => {'op': 'remove', 'menuItemId': i.menuItemId},
        'set_qty' => {'op': 'set_qty', 'menuItemId': i.menuItemId, 'quantity': i.quantity},
        _ => {'op': 'set_modifiers', 'menuItemId': i.menuItemId, 'modifiers': i.modifiers},
      };

  String _errorText(Object e) => e is OfflineException ? Msg.offline : 'Something went wrong: $e';

  Future<void> send() async {
    final d = draft;
    if (d == null || blockReason() != null) return;
    busy = true;
    say('Sending…');
    notifyListeners();
    final t = d.mode == 'changes' ? d.table : table;
    try {
      if (d.mode == 'changes') {
        if (d.orderId == null) throw ApiException(400, 'table $t has no open order');
        await api('/api/orders/${d.orderId}/changes', {
          'clientChangeId': d.clientId,
          'ops': [for (final i in d.items) opFor(d, i)],
        });
      } else {
        await api('/api/orders/confirm', {
          'clientOrderId': d.clientId,
          'tableNumber': t,
          'source': d.source,
          'lines': [for (final i in d.items) i.toJson()],
        });
      }
      draft = null;
      onToast?.call('Sent to kitchen', false);
      say('Table $t sent to kitchen.', 'ok');
      heard = '';
      await refreshTables();
      await loadOpen();
    } catch (e) {
      // The draft and its id stay, so tapping Send again is safe.
      final reason = e is OfflineException ? 'no connection' : '$e';
      onToast?.call('Not sent: $reason', true);
      say('Not sent: $reason. Tap Send to try again.', 'err');
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  /// Folds a parse result into the draft. Returns the message to show, or null to show the hint.
  Future<(String, String)?> absorb(Map r, String source) async {
    final d = draft;
    final busyDraft = d != null && d.hasContent;
    final rTable = r['table'] as int?;
    final lines = r['lines'] as List? ?? const [];
    final unclear = r['unclear'] as List? ?? const [];
    if (busyDraft && rTable != null && rTable != draftTable) return (Msg.finishFirst, 'err');
    if (rTable != null && rTable != table) await selectTable(rTable);
    if (r['intent'] == 'table_only') return ('Table $rTable selected.', 'ok');
    if (lines.isEmpty && unclear.isEmpty) return (Msg.notMenu, 'err');
    if (changeOp.containsKey(r['intent']) && r['openOrderId'] == null) {
      return ('Table ${rTable ?? table} has no open order to change.', 'err');
    }
    if (!busyDraft) {
      draft = newDraft(r, source);
      return null;
    }
    // Only plain additions join an open draft; a change on top of a new order would be ambiguous.
    if (d.mode != 'confirm' || changeOp.containsKey(r['intent'])) return (Msg.finishFirst, 'err');
    for (final l in lines) {
      addItem(d, _line(l as Map));
    }
    d.unclear.addAll([for (final u in unclear) Unclear.fromJson(u as Map)]);
    return ('Added to the list.', 'ok');
  }

  Future<void> handleTranscript(String text, {List<String> alternatives = const [], String source = 'voice'}) async {
    final transcript = text.trim();
    if (transcript.isEmpty) {
      say(Msg.noHear, 'err');
      return notifyListeners();
    }
    heard = transcript;
    busy = true;
    say(Msg.processing);
    notifyListeners();
    void Function()? then;
    try {
      final body = <String, dynamic>{'transcript': transcript, 'alternatives': alternatives};
      if (table != null) body['tableNumber'] = table;
      final r = await api('/api/parse', body) as Map;
      if (r['intent'] == 'confirm') {
        then = draft != null ? send : () => say(Msg.nothingToSend, 'err');
      } else if (r['intent'] == 'reject') {
        then = draft != null ? discard : () => say(Msg.nothingToDiscard);
      } else {
        final msg = await absorb(r, source);
        then = msg == null ? hint : () => say(msg.$1, msg.$2);
      }
    } catch (e) {
      then = () => say(_errorText(e), 'err');
    } finally {
      busy = false;
    }
    then();
    notifyListeners();
  }

  /// One live-socket event. On every (re)connect the socket sends a snapshot, so missed events never matter.
  Future<void> onEvent(Map e) async {
    final type = e['type'] as String? ?? '';
    if (type != 'snapshot' && !type.startsWith('order.')) return;
    final data = e['data'] as Map?;
    if (type == 'order.status' && data?['status'] == 'ready') onReady?.call(data!['tableNumber'] as int);
    try {
      await refreshTables();
      if (table != null && (type == 'snapshot' || data?['tableNumber'] == table)) await loadOpen();
    } catch (_) {
      // The next event or reconnect reloads everything.
    }
    notifyListeners();
  }
}
