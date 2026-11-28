// Order flow against a fake server: parse, review, send, and the safety rules around them.
import 'package:flutter_test/flutter_test.dart';
import 'package:otter_waiter/waiter.dart';

const menu = [
  {'id': 1, 'name': 'Paneer Tikka Masala', 'pricePaise': 26000},
  {'id': 2, 'name': 'Butter Roti', 'pricePaise': 3000},
];

class FakeServer {
  final calls = <(String, Map<String, dynamic>?)>[];
  Map<String, dynamic> parseReply = {};
  Object? failConfirm;

  Future<dynamic> call(String path, [Map<String, dynamic>? body]) async {
    calls.add((path, body));
    if (path == '/api/menu') return menu;
    if (path == '/api/tables') return [{'number': 5, 'orderId': null, 'status': 'free', 'totalPaise': 0}];
    if (path == '/api/parse') return parseReply;
    if (path == '/api/orders/confirm') {
      if (failConfirm != null) throw failConfirm!;
      return {'ok': true};
    }
    throw ApiException(404, 'Not found');
  }
}

Map<String, dynamic> reply({String intent = 'new_order', int? table, List lines = const [], List unclear = const [], int? openOrderId}) =>
    {'intent': intent, 'table': table, 'lines': lines, 'unclear': unclear, 'openOrderId': openOrderId};

void main() {
  late FakeServer server;
  late Waiter w;

  setUp(() async {
    server = FakeServer();
    w = Waiter(server.call);
    await w.load();
  });

  test('rupees uses Indian grouping', () {
    expect(rupees(26000), '₹260');
    expect(rupees(12345600), '₹1,23,456');
    expect(rupees(150), '₹1.50');
  });

  test('spoken order becomes a draft for the named table, then sends once with lines', () async {
    server.parseReply = reply(table: 5, lines: [
      {'menuItemId': 1, 'quantity': 1, 'modifiers': ['LESS_SPICY']},
      {'menuItemId': 2, 'quantity': 4, 'modifiers': []},
    ]);
    await w.handleTranscript('table five ek paneer tikka masala kam teekha char roti');
    expect(w.table, 5);
    expect(w.draft!.items.length, 2);
    expect(w.draftTotal(w.draft!), 26000 + 4 * 3000);
    expect(w.blockReason(), isNull);

    await w.send();
    final (path, body) = server.calls.firstWhere((c) => c.$1 == '/api/orders/confirm');
    expect(path, '/api/orders/confirm');
    expect(body!['tableNumber'], 5);
    expect((body['lines'] as List).length, 2);
    expect(w.draft, isNull);
  });

  test('same dish with same requests merges; quantity is capped', () async {
    server.parseReply = reply(table: 5, lines: [{'menuItemId': 2, 'quantity': 30, 'modifiers': []}]);
    await w.handleTranscript('tees roti');
    await w.handleTranscript('tees roti aur');
    expect(w.draft!.items.single.quantity, maxQty);
  });

  test('unclear dish blocks Send until picked', () async {
    server.parseReply = reply(table: 5, unclear: [
      {'text': 'paneer', 'quantity': 2, 'modifiers': [], 'options': [1]},
    ]);
    await w.handleTranscript('table three paneer');
    expect(w.blockReason(), 'Choose a dish first.');
    w.pick(w.draft!.unclear.single, 1);
    expect(w.draft!.items.single.quantity, 2);
    expect(w.blockReason(), isNull);
  });

  test('failed send keeps the draft and its id, so a retry cannot duplicate', () async {
    server.parseReply = reply(table: 5, lines: [{'menuItemId': 2, 'quantity': 1, 'modifiers': []}]);
    await w.handleTranscript('ek roti');
    final id = w.draft!.clientId;
    server.failConfirm = OfflineException();
    await w.send();
    expect(w.draft!.clientId, id);
    expect(w.status, contains('Not sent: no connection'));
  });

  test('"haan" sends the draft; "nahi" with nothing open says so', () async {
    server.parseReply = reply(intent: 'reject');
    await w.handleTranscript('nahi');
    expect(w.status, Msg.nothingToDiscard);

    server.parseReply = reply(table: 5, lines: [{'menuItemId': 2, 'quantity': 1, 'modifiers': []}]);
    await w.handleTranscript('ek roti');
    server.parseReply = reply(intent: 'confirm');
    await w.handleTranscript('haan');
    expect(server.calls.where((c) => c.$1 == '/api/orders/confirm').length, 1);
  });

  test('change with no open order is refused', () async {
    server.parseReply = reply(intent: 'remove', table: 5, lines: [{'menuItemId': 2, 'quantity': 1, 'modifiers': []}]);
    await w.handleTranscript('roti cancel karo');
    expect(w.draft, isNull);
    expect(w.status, 'Table 5 has no open order to change.');
  });
}
