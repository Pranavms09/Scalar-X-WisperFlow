// Otter Waiter: Flutter app for waiters, same flow and server as the /w/ web app.
// Screens: boot (load config) → sign-in (unless demo mode) → access check → tables + order panel.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import 'api.dart';
import 'waiter.dart';

// Warm monochrome palette from public/w/app.css.
const paper = Color(0xFFF5F0E6);
const ivory = Color(0xFFFAF7F2);
const ink = Color(0xFF1B1916);
const stone = Color(0xFF6F675D);
const hair = Color(0xFFE2DACB);
const saffron = Color(0xFFD98E1F);
const okBg = Color(0xFFE4EEDD);
const okInk = Color(0xFF2F5E2B);
const warnBg = Color(0xFFF7E6C6);
const warnInk = Color(0xFF7A4B08);
const errBg = Color(0xFFF6DFDB);
const errInk = Color(0xFF8F2A20);

// Same sentences as the parser tests, so the flow works with no microphone.
const demoSentences = [
  'table five ek paneer tikka masala kam teekha char roti do dal khichdi bina pyaaz',
  'table 5 do roti aur',
  'roti cancel karo',
  'dal do nahi teen',
  'dal khichdi kam teekha',
  'टेबल पाँच एक पनीर टिक्का मसाला कम तीखा चार रोटी',
  'table seven two chicken biryani one veg soup one by two',
  'table three paneer',
  'table two dikka masala',
  'ek butter roti do jeera rice',
  'haan',
  'हाँ',
  'theek hai',
  'nahi',
  'dobara',
];

const filters = [
  ('all', 'All'),
  ('free', 'Free'),
  ('sent', 'Sent'),
  ('preparing', 'Cooking'),
  ('ready', 'Ready'),
  ('served', 'Served'),
];

const languages = [('hi-IN', 'Hindi / Hinglish'), ('en-IN', 'English (India)'), ('mr-IN', 'Marathi')];

void main() => runApp(const OtterApp());

final _border = OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: hair));

class OtterApp extends StatelessWidget {
  const OtterApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Otter Waiter',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(seedColor: saffron, surface: paper, primary: ink),
          scaffoldBackgroundColor: paper,
          appBarTheme: const AppBarTheme(backgroundColor: paper, foregroundColor: ink, elevation: 0, scrolledUnderElevation: 0),
          inputDecorationTheme: InputDecorationTheme(
            filled: true,
            fillColor: ivory,
            border: _border,
            enabledBorder: _border,
            isDense: true,
          ),
          outlinedButtonTheme: OutlinedButtonThemeData(
            style: OutlinedButton.styleFrom(foregroundColor: ink, side: const BorderSide(color: hair), backgroundColor: ivory),
          ),
          filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(backgroundColor: ink, foregroundColor: ivory)),
        ),
        home: const Boot(),
      );
}

// ---- boot: config, sign-in, access ----

class Boot extends StatefulWidget {
  const Boot({super.key});

  @override
  State<Boot> createState() => _BootState();
}

enum _Stage { loading, offline, signIn, noAccess, ready }

class _BootState extends State<Boot> {
  final api = Api();
  var stage = _Stage.loading;
  String problem = '';

  @override
  void initState() {
    super.initState();
    start();
  }

  Future<void> start() async {
    setState(() => stage = _Stage.loading);
    try {
      await api.init();
      if (api.authEnabled && !api.signedIn) return setState(() => stage = _Stage.signIn);
      await checkAccess();
    } catch (e) {
      setState(() {
        problem = e is OfflineException ? Msg.offline : 'Server error: $e';
        stage = _Stage.offline;
      });
    }
  }

  Future<void> checkAccess() async {
    if (!api.authEnabled) return setState(() => stage = _Stage.ready);
    final issue = await api.accessProblem();
    setState(() {
      problem = issue ?? '';
      stage = issue == null ? _Stage.ready : _Stage.noAccess;
    });
  }

  Future<void> signOut() async {
    await api.signOut();
    setState(() => stage = _Stage.signIn);
  }

  @override
  Widget build(BuildContext context) => switch (stage) {
        _Stage.loading => const Scaffold(body: Center(child: CircularProgressIndicator(color: ink))),
        _Stage.offline => _Message(
            title: 'No connection',
            body: '$problem\n\nServer: $apiBase',
            action: FilledButton(onPressed: start, child: const Text('Try again')),
          ),
        _Stage.signIn => SignInScreen(api: api, onDone: () => checkAccess()),
        _Stage.noAccess => _Message(
            title: 'No access',
            body: '$problem\n\nSigned in as ${api.email ?? 'unknown'}. Ask the manager to add you to the waiter list.',
            action: FilledButton(onPressed: signOut, child: const Text('Sign out')),
          ),
        _Stage.ready => HomeScreen(api: api, onSignOut: signOut),
      };
}

class _Message extends StatelessWidget {
  const _Message({required this.title, required this.body, required this.action});
  final String title;
  final String body;
  final Widget action;

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(28),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('OTTER WAITER', style: TextStyle(letterSpacing: 1.5, fontSize: 12, color: stone)),
                const SizedBox(height: 8),
                Text(title, style: const TextStyle(fontSize: 30, fontFamily: 'serif', color: ink)),
                const SizedBox(height: 12),
                Text(body, style: const TextStyle(color: stone, height: 1.4)),
                const SizedBox(height: 24),
                action,
              ],
            ),
          ),
        ),
      );
}

class SignInScreen extends StatefulWidget {
  const SignInScreen({super.key, required this.api, required this.onDone});
  final Api api;
  final VoidCallback onDone;

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen> {
  final email = TextEditingController();
  final password = TextEditingController();
  var creating = false;
  var working = false;
  var hide = true;
  String note = '';
  var noteIsError = false;

  Future<void> run(Future<void> Function() action, {String? success}) async {
    setState(() {
      working = true;
      note = '';
    });
    try {
      await action();
      if (success != null) setState(() => note = success);
    } catch (e) {
      setState(() {
        note = e is OfflineException ? 'No connection. Check the internet and try again' : '$e';
        noteIsError = !note.startsWith('We sent');
      });
      return;
    } finally {
      if (mounted) setState(() => working = false);
    }
    if (success == null) widget.onDone();
  }

  void submit() {
    final address = email.text.trim();
    if (address.isEmpty || password.text.length < 6) {
      return setState(() {
        note = 'Type your email and a password of at least 6 characters.';
        noteIsError = true;
      });
    }
    noteIsError = false;
    run(() => widget.api.signIn(address, password.text, create: creating));
  }

  void forgot() {
    final address = email.text.trim();
    if (address.isEmpty) {
      return setState(() {
        note = 'Type your email first, then tap Forgot password.';
        noteIsError = true;
      });
    }
    noteIsError = false;
    run(() => widget.api.resetPassword(address), success: 'If $address has an account, a reset link is on its way.');
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(28, 48, 28, 28),
            children: [
              const Text('WAITER SIGN-IN', style: TextStyle(letterSpacing: 1.5, fontSize: 12, color: stone)),
              const SizedBox(height: 8),
              Text(creating ? 'Create your waiter account.' : 'Welcome back to service.',
                  style: const TextStyle(fontSize: 30, fontFamily: 'serif', color: ink)),
              const SizedBox(height: 8),
              Text(
                creating ? 'Use your work email. We send a link to verify it.' : 'Use the account the manager added to the waiter list.',
                style: const TextStyle(color: stone),
              ),
              const SizedBox(height: 24),
              if (note.isNotEmpty)
                Container(
                  margin: const EdgeInsets.only(bottom: 16),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: noteIsError ? errBg : okBg, borderRadius: BorderRadius.circular(10)),
                  child: Text(note, style: TextStyle(color: noteIsError ? errInk : okInk)),
                ),
              TextField(
                controller: email,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.username],
                decoration: const InputDecoration(labelText: 'Email'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: password,
                obscureText: hide,
                autofillHints: [creating ? AutofillHints.newPassword : AutofillHints.password],
                onSubmitted: (_) => submit(),
                decoration: InputDecoration(
                  labelText: 'Password',
                  suffixIcon: TextButton(onPressed: () => setState(() => hide = !hide), child: Text(hide ? 'Show' : 'Hide')),
                ),
              ),
              if (!creating)
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(onPressed: working ? null : forgot, child: const Text('Forgot password?')),
                ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: working ? null : submit,
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                child: Text(working ? 'Please wait…' : (creating ? 'Create account' : 'Sign in')),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: working ? null : () => setState(() => creating = !creating),
                style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
                child: Text(creating ? 'Back to sign in' : 'Create account'),
              ),
              const SizedBox(height: 16),
              const Text('New accounts must verify their email first.', style: TextStyle(color: stone, fontSize: 12)),
            ],
          ),
        ),
      );
}

// ---- home: tables, order panel, mic ----

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api, required this.onSignOut});
  final Api api;
  final VoidCallback onSignOut;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late final waiter = Waiter(widget.api.call);
  final typed = TextEditingController();
  final readyTables = <int>{};
  Timer? bannerTimer;
  Timer? offlineTimer;
  void Function()? closeLive;
  var online = false;
  var showOffline = false;
  var lang = 'hi-IN';
  var loadError = '';

  @override
  void initState() {
    super.initState();
    waiter.addListener(() => setState(() {}));
    waiter.onToast = (text, isError) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(text),
          backgroundColor: isError ? errInk : ink,
          duration: const Duration(milliseconds: 2600),
        ));
    waiter.onReady = ready;
    start();
  }

  Future<void> start() async {
    try {
      await waiter.load();
      setState(() => loadError = '');
      closeLive ??= widget.api.live(waiter.onEvent, setOnline);
    } catch (e) {
      setState(() => loadError = e is OfflineException ? Msg.offline : 'Server error: $e');
    }
  }

  // A short grace period hides the normal "offline" before the first connect.
  void setOnline(bool value) {
    if (!mounted) return;
    offlineTimer?.cancel();
    setState(() {
      online = value;
      if (value) showOffline = false;
    });
    if (!value) offlineTimer = Timer(const Duration(milliseconds: 2500), () => setState(() => showOffline = true));
  }

  void ready(int table) {
    bannerTimer?.cancel();
    setState(() => readyTables.add(table));
    bannerTimer = Timer(const Duration(seconds: 12), () => setState(readyTables.clear));
    HapticFeedback.heavyImpact();
    SystemSound.play(SystemSoundType.alert);
  }

  @override
  void dispose() {
    closeLive?.call();
    bannerTimer?.cancel();
    offlineTimer?.cancel();
    super.dispose();
  }

  String get bannerText {
    final list = readyTables.toList()..sort();
    return list.length == 1
        ? 'Table ${list.first} is ready'
        : 'Tables ${list.sublist(0, list.length - 1).join(', ')} and ${list.last} are ready';
  }

  void sendTyped() {
    final text = typed.text;
    typed.clear();
    waiter.handleTranscript(text, source: 'typed');
  }

  @override
  Widget build(BuildContext context) {
    final email = widget.api.email;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Otter', style: TextStyle(fontFamily: 'serif', fontSize: 26)),
        actions: [
          _Pill(online ? 'live' : 'offline', online ? okBg : errBg, online ? okInk : errInk),
          PopupMenuButton<String>(
            onSelected: (_) => widget.onSignOut(),
            itemBuilder: (_) => [
              PopupMenuItem(enabled: false, child: Text(widget.api.authEnabled ? (email ?? 'signed in') : 'demo mode, auth not set')),
              if (widget.api.authEnabled) const PopupMenuItem(value: 'out', child: Text('Sign out')),
            ],
          ),
        ],
      ),
      body: SafeArea(
        child: Column(children: [
          if (showOffline)
            Container(
              width: double.infinity,
              color: errBg,
              padding: const EdgeInsets.all(8),
              child: const Text('Offline. Reconnecting…', textAlign: TextAlign.center, style: TextStyle(color: errInk)),
            ),
          if (readyTables.isNotEmpty)
            Container(
              color: okBg,
              padding: const EdgeInsets.fromLTRB(16, 4, 4, 4),
              child: Row(children: [
                Expanded(child: Text(bannerText, style: const TextStyle(color: okInk, fontWeight: FontWeight.w700))),
                TextButton(onPressed: () => setState(readyTables.clear), child: const Text('OK')),
              ]),
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: start,
              child: ListView(padding: const EdgeInsets.all(16), children: [
                if (loadError.isNotEmpty) ...[
                  _Status(loadError, 'err'),
                  OutlinedButton(onPressed: start, child: const Text('Try again')),
                ],
                _floor(),
                const SizedBox(height: 20),
                _panel(),
              ]),
            ),
          ),
          _controls(),
        ]),
      ),
    );
  }

  Widget _floor() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('FLOOR · ${waiter.tables.length} TABLES', style: const TextStyle(letterSpacing: 1.2, fontSize: 12, color: stone)),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(children: [
            for (final (f, label) in filters)
              Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text('$label ${waiter.countFor(f)}'),
                  selected: waiter.filter == f,
                  showCheckmark: false,
                  selectedColor: ink,
                  backgroundColor: ivory,
                  side: const BorderSide(color: hair),
                  labelStyle: TextStyle(color: waiter.filter == f ? ivory : ink),
                  onSelected: (_) => setState(() => waiter.filter = f),
                ),
              ),
          ]),
        ),
        const SizedBox(height: 10),
        if (waiter.tables.isEmpty)
          const Text('Tables will appear when the server is reachable.', style: TextStyle(color: stone))
        else
          Wrap(spacing: 8, runSpacing: 8, children: [for (final t in waiter.shownTables) _tableTile(t)]),
      ]);

  Widget _tableTile(Map<String, dynamic> t) {
    final n = t['number'] as int;
    final status = t['status'] as String;
    final selected = n == waiter.table;
    final (bg, fg) = switch (status) {
      'ready' => (okBg, okInk),
      'sent' || 'preparing' => (warnBg, warnInk),
      _ => (paper, stone),
    };
    return Semantics(
      button: true,
      selected: selected,
      label: 'Table $n, ${statusLabel[status] ?? status}',
      child: InkWell(
        onTap: () => waiter.tapTable(n),
        borderRadius: BorderRadius.circular(12),
        child: Container(
          width: 96,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: ivory,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: selected ? ink : hair, width: selected ? 2 : 1),
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('T$n', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: ink)),
            const SizedBox(height: 4),
            _Pill(statusLabel[status] ?? status, bg, fg),
            if (status == 'ready') const Text('● pick up', style: TextStyle(color: okInk, fontSize: 12)),
            if (t['orderId'] != null)
              Text(rupees(t['totalPaise'] as int), style: const TextStyle(fontFamily: 'monospace', fontSize: 12, color: stone)),
          ]),
        ),
      ),
    );
  }

  Widget _panel() {
    final active = waiter.activeLines;
    final d = waiter.draft;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(
        waiter.table == null ? 'NO TABLE SELECTED' : 'TABLE ${waiter.table} · ${active.isEmpty ? 'NO ORDER YET' : 'OPEN ORDER'}',
        style: const TextStyle(letterSpacing: 1.2, fontSize: 12, color: stone),
      ),
      const SizedBox(height: 4),
      Text(
        waiter.table == null ? 'Pick a table or say "table five".' : (active.isEmpty ? 'Speak the first order.' : 'Speak the next round.'),
        style: const TextStyle(fontSize: 24, fontFamily: 'serif', color: ink),
      ),
      if (active.isNotEmpty) _sentLines(active),
      if (d != null) _reviewCard(d),
      if (waiter.status.isNotEmpty) _Status(waiter.status, waiter.tone),
      if (waiter.heard.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text('Heard: "${waiter.heard}"', style: const TextStyle(color: stone, fontStyle: FontStyle.italic)),
        ),
    ]);
  }

  Widget _sentLines(List<Map<String, dynamic>> active) => Container(
        margin: const EdgeInsets.only(top: 12),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: ivory, border: Border.all(color: hair), borderRadius: BorderRadius.circular(12)),
        child: Column(children: [
          for (final l in active)
            _Leader(
              '${l['quantity']} ${l['name']}${(l['modifiers'] as List).isEmpty ? '' : ' · ${(l['modifiers'] as List).map((m) => modWord(m as String)).join(', ')}'}',
              rupees((l['quantity'] as int) * (l['pricePaise'] as int)),
            ),
          const Divider(color: hair),
          _Leader('Sent so far', rupees(waiter.open?['totalPaise'] as int? ?? 0), bold: true),
        ]),
      );

  Widget _reviewCard(Draft d) {
    final table = waiter.draftTable;
    final block = waiter.blockReason();
    final hintText = table == null
        ? 'Pick a table first'
        : d.unclear.isNotEmpty
            ? 'Pick one option above, then send'
            : 'Say "haan" or tap Send';
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: ivory, border: Border.all(color: ink), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(child: Text(titles[d.intent] ?? 'Order', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700))),
          _Pill(table == null ? 'No table' : 'Table $table', table == null ? errBg : paper, table == null ? errInk : ink),
        ]),
        for (final i in d.items) _lineRow(d, i),
        for (final u in d.unclear) _choiceBox(u),
        if (d.mode == 'confirm' && d.items.isNotEmpty) ...[
          const Divider(color: hair),
          _Leader(d.intent == 'add_more' ? 'Adds' : 'Total', rupees(waiter.draftTotal(d)), bold: true),
        ],
        const SizedBox(height: 6),
        Text(hintText, style: const TextStyle(color: stone, fontSize: 13)),
        const SizedBox(height: 8),
        Row(children: [
          Expanded(
            child: FilledButton.icon(
              onPressed: block == null ? waiter.send : null,
              icon: const Icon(Icons.check),
              label: Text(waiter.busy ? 'Sending…' : 'Send to kitchen'),
            ),
          ),
          const SizedBox(width: 8),
          OutlinedButton(onPressed: waiter.busy ? null : waiter.discard, child: const Text('Discard')),
        ]),
      ]),
    );
  }

  Widget _lineRow(Draft d, Item item) {
    final m = waiter.menu[item.menuItemId];
    final name = m?['name'] as String? ?? 'Unknown dish';
    final showQty = d.op != 'remove' && d.op != 'set_modifiers';
    final count = waiter.onTable(item.menuItemId);
    // Remove and change-quantity lines still name the dish, so the waiter sees what they confirm.
    final action = switch (d.op) {
      'remove' => 'Remove from table',
      'set_qty' => 'Set quantity to ${item.quantity}',
      _ => null,
    };
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(children: [
        if (showQty) ...[
          IconButton.outlined(
            tooltip: 'One less $name',
            onPressed: item.quantity <= 1 ? null : () => waiter.bump(item, -1),
            icon: const Icon(Icons.remove),
          ),
          SizedBox(width: 28, child: Text('${item.quantity}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 18))),
          IconButton.outlined(
            tooltip: 'One more $name',
            onPressed: item.quantity >= maxQty ? null : () => waiter.bump(item, 1),
            icon: const Icon(Icons.add),
          ),
        ],
        const SizedBox(width: 8),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: const TextStyle(fontWeight: FontWeight.w600)),
            if (action != null)
              Text('$action · ${count > 0 ? 'now $count on table' : 'not on this table'}',
                  style: TextStyle(fontSize: 12, color: count > 0 ? stone : warnInk)),
            if (item.modifiers.isNotEmpty)
              Wrap(spacing: 4, children: [for (final mod in item.modifiers) _Pill(modWord(mod), paper, ink)]),
          ]),
        ),
        if (d.mode == 'confirm' && m != null)
          Text(rupees((m['pricePaise'] as int) * item.quantity), style: const TextStyle(fontFamily: 'monospace')),
        IconButton(tooltip: 'Drop $name', onPressed: () => waiter.drop(item), icon: const Icon(Icons.delete_outline)),
      ]),
    );
  }

  Widget _choiceBox(Unclear u) {
    final said = ['You said "${u.text}"', if (u.quantity > 1) '${u.quantity} plates', ...u.modifiers.map(modWord)];
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 6),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: warnBg, borderRadius: BorderRadius.circular(10)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Which one? (${u.text})', style: const TextStyle(fontWeight: FontWeight.w700, color: warnInk)),
        Text(said.join(' · '), style: const TextStyle(fontSize: 12, color: warnInk)),
        const SizedBox(height: 6),
        Wrap(spacing: 6, runSpacing: 6, children: [
          for (final id in u.options.take(maxOptions))
            if (waiter.menu[id] != null)
              OutlinedButton(
                onPressed: () => waiter.pick(u, id),
                child: Text('${waiter.menu[id]!['name']}  ${rupees(waiter.menu[id]!['pricePaise'] as int)}'),
              ),
          OutlinedButton(onPressed: () => waiter.pick(u, null), child: const Text('None of these')),
        ]),
      ]),
    );
  }

  Widget _controls() => Container(
        decoration: const BoxDecoration(color: ivory, border: Border(top: BorderSide(color: hair))),
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                initialValue: lang,
                decoration: const InputDecoration(labelText: 'Speech language'),
                items: [for (final (code, label) in languages) DropdownMenuItem(value: code, child: Text(label))],
                onChanged: (v) => setState(() => lang = v ?? lang),
              ),
            ),
            const SizedBox(width: 12),
            HoldMic(waiter: waiter, lang: lang),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Expanded(
              child: TextField(
                controller: typed,
                textInputAction: TextInputAction.send,
                onSubmitted: (_) => sendTyped(),
                decoration: const InputDecoration(hintText: 'Or type: "table 5 do roti"'),
              ),
            ),
            IconButton(tooltip: 'Send typed order', onPressed: sendTyped, icon: const Icon(Icons.send)),
            PopupMenuButton<String>(
              tooltip: 'Try a sample sentence',
              icon: const Icon(Icons.lightbulb_outline),
              onSelected: (s) => waiter.handleTranscript(s, source: 'demo'),
              itemBuilder: (_) => [for (final s in demoSentences) PopupMenuItem(value: s, child: Text(s))],
            ),
          ]),
        ]),
      );
}

/// Press-and-hold mic using Android's speech recognition. Knows about speech, not orders:
/// the final words go to [Waiter.handleTranscript], alternatives included for the server to pick from.
class HoldMic extends StatefulWidget {
  const HoldMic({super.key, required this.waiter, required this.lang});
  final Waiter waiter;
  final String lang;

  @override
  State<HoldMic> createState() => _HoldMicState();
}

class _HoldMicState extends State<HoldMic> {
  static const minHold = Duration(milliseconds: 400);
  static const blocked = 'Microphone is blocked. Allow it in Settings, or type the order.';
  static const noNet = 'Voice needs internet. Type the order instead.';
  static const noLang = 'This language is not available on this phone. Pick another, or type the order.';

  // Android SpeechRecognizer error codes, in the website's words.
  static const errors = {
    'error_insufficient_permissions': blocked,
    'error_permission': blocked,
    'error_network': noNet,
    'error_network_timeout': noNet,
    'error_server': noNet,
    'error_server_disconnected': noNet,
    'error_no_match': Msg.noHear,
    'error_speech_timeout': "Didn't hear anything. Hold the mic and speak.",
    'error_busy': 'Voice is busy. Wait a second and try again.',
    'error_audio_error': 'No microphone found. Type the order instead.',
    'error_language_not_supported': noLang,
    'error_language_unavailable': noLang,
  };

  final stt = SpeechToText();
  var ready = false;
  var held = false;
  var listening = false;
  // True once this hold's words were handed on or its error was shown, so it ends exactly once.
  var done = true;
  DateTime pressedAt = DateTime.now();
  String words = '';
  List<String> alternatives = [];
  Timer? giveUp;

  Waiter get w => widget.waiter;

  void tell(String text, [String tone = 'err']) => w.show(text: text, t: tone);

  void setListening(bool value) {
    if (mounted) setState(() => listening = value);
  }

  void handOff() {
    giveUp?.cancel();
    setListening(false);
    if (done) return;
    done = true;
    if (words.trim().isEmpty) return tell(Msg.noHear);
    w.handleTranscript(words, alternatives: alternatives);
  }

  void onResult(SpeechRecognitionResult r) {
    words = r.recognizedWords;
    alternatives = [for (final a in r.alternates.skip(1)) a.recognizedWords];
    w.show(words: words);
  }

  // 'done' comes after the last result, whether the waiter let go or the recognizer stopped on a pause.
  void onStatus(String status) {
    if (status == 'done') handOff();
  }

  void onError(SpeechRecognitionError e) {
    final permission = errors[e.errorMsg] == blocked;
    // A pause can end recognition with an error after words were heard; keep those words.
    if (!permission && words.trim().isNotEmpty) return handOff();
    giveUp?.cancel();
    setListening(false);
    if (done) return;
    done = true;
    tell(errors[e.errorMsg] ?? 'Speech error: ${e.errorMsg}. Type the order instead.');
  }

  Future<void> start() async {
    if (listening || w.busy) return;
    if (!ready) {
      // The first press only asks for the mic: the permission dialog would swallow the finger's release.
      ready = await stt.initialize(onError: onError, onStatus: onStatus);
      return ready ? tell('Mic ready. Hold and speak.', 'ok') : tell('Voice is not available on this phone. Type the order instead.');
    }
    held = true;
    done = false;
    words = '';
    alternatives = [];
    pressedAt = DateTime.now();
    HapticFeedback.lightImpact();
    w.show(text: 'Listening… let go when you finish.', words: '');
    setListening(true);
    await stt.listen(
      onResult: onResult,
      listenOptions: SpeechListenOptions(
        localeId: widget.lang,
        partialResults: true,
        cancelOnError: true,
        listenMode: ListenMode.dictation,
        pauseFor: const Duration(seconds: 5),
      ),
    );
    if (!held) await finishHold(); // let go before listening had started
  }

  Future<void> stop() async {
    if (!held) return;
    held = false;
    if (!stt.isListening && !listening) return;
    await finishHold();
  }

  Future<void> finishHold() async {
    if (DateTime.now().difference(pressedAt) < minHold) {
      done = true;
      setListening(false);
      await stt.cancel();
      return tell('Keep holding the mic while you speak.');
    }
    await stt.stop();
    // Some phones never send 'done'; hand on what was heard anyway.
    giveUp = Timer(const Duration(seconds: 3), handOff);
  }

  @override
  void dispose() {
    giveUp?.cancel();
    stt.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final caption = listening ? 'Listening…' : (w.busy ? 'Working…' : 'Hold and speak');
    return Semantics(
      button: true,
      label: caption,
      child: Listener(
        onPointerDown: (_) => start(),
        onPointerUp: (_) => stop(),
        onPointerCancel: (_) => stop(),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 150),
            width: listening ? 76 : 68,
            height: listening ? 76 : 68,
            decoration: BoxDecoration(color: listening ? saffron : ink, shape: BoxShape.circle),
            child: Icon(listening ? Icons.graphic_eq : Icons.mic, color: ivory, size: 32),
          ),
          const SizedBox(height: 4),
          Text(caption, style: const TextStyle(fontSize: 11, color: stone)),
        ]),
      ),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill(this.text, this.bg, this.fg);
  final String text;
  final Color bg;
  final Color fg;

  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.symmetric(vertical: 2, horizontal: 2),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(99), border: Border.all(color: hair)),
        child: Text(text, style: TextStyle(color: fg, fontSize: 12, fontWeight: FontWeight.w600)),
      );
}

class _Status extends StatelessWidget {
  const _Status(this.text, this.tone);
  final String text;
  final String tone;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) { 'err' => (errBg, errInk), 'ok' => (okBg, okInk), _ => (ivory, ink) };
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(color: bg, border: Border.all(color: hair), borderRadius: BorderRadius.circular(10)),
      child: Text(text, style: TextStyle(color: fg)),
    );
  }
}

class _Leader extends StatelessWidget {
  const _Leader(this.left, this.right, {this.bold = false});
  final String left;
  final String right;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(fontWeight: bold ? FontWeight.w700 : FontWeight.normal, color: ink);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(children: [
        Expanded(child: Text(left, style: style)),
        Text(right, style: style.copyWith(fontFamily: 'monospace')),
      ]),
    );
  }
}
