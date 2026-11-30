import 'dart:convert';

import 'package:diabeta/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  testWidgets('dashboard retries a saved write after reopening without duplicates',
      (tester) async {
    final payload = base64Url.encode(utf8.encode('{"sub":"demo-account"}'));
    final token = 'e30.$payload.fake';
    FlutterSecureStorage.setMockInitialValues({'token': token});
    var connected = false;
    final posts = <Map<String, dynamic>>[];
    final savedByRequestId = <String, Map<String, dynamic>>{};
    final client = MockClient((request) async {
      expect(request.headers['Authorization'], 'Bearer $token');
      if (request.method == 'POST') {
        expect(request.url.path, '/glucose');
        final reading = jsonDecode(request.body) as Map<String, dynamic>;
        posts.add(reading);
        // The server stored the reading before its acknowledgement was lost.
        savedByRequestId.putIfAbsent(
          reading['clientRequestId'] as String,
          () => reading,
        );
        return http.Response('{}', connected ? 201 : 503);
      }
      if (request.url.path == '/glucose' && connected) {
        return http.Response(jsonEncode(savedByRequestId.values.toList()), 200);
      }
      return http.Response('[]', 200);
    });
    addTearDown(client.close);

    await http.runWithClient(() async {
      await tester
          .pumpWidget(MaterialApp(home: Dashboard(onLogout: () async {})));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(find.text('Registrar glucosa'), 120);
      await tester.tap(find.text('Registrar glucosa'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField), '123');
      await tester.tap(find.text('Guardar'));
      await tester.pumpAndSettle();
      expect(posts, hasLength(1));
      tester.state<ScrollableState>(find.byType(Scrollable)).position.jumpTo(0);
      await tester.pumpAndSettle();
      expect(find.text('Lecturas de glucosa pendientes de sincronizar: 1'),
          findsOneWidget);

      connected = true;
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpAndSettle();
      await tester
          .pumpWidget(MaterialApp(home: Dashboard(onLogout: () async {})));
      await tester.pumpAndSettle();
      expect(posts, hasLength(2));
      expect(posts.last, posts.first);
      expect(savedByRequestId, hasLength(1));
      expect(find.text('Lecturas de glucosa pendientes de sincronizar: 1'),
          findsNothing);
      expect(find.text('123.0 mg/dL'), findsOneWidget);
    }, () => client);
  });
}
