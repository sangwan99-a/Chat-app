// ignore_for_file: deprecated_member_use
import 'package:flutter/material.dart';
import 'services/push_notification_service.dart';
import 'services/chat_api.dart';
import 'chat_thread_page.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await PushNotificationService.instance.initialize();
  runApp(const ChatApp());
}

class ChatApp extends StatelessWidget {
  const ChatApp({super.key, this.api});
  final ChatApi? api;

  @override
  Widget build(BuildContext context) {
    const seed = Color(0xFF6558E8);
    return MaterialApp(
      title: 'Chat',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: seed),
        scaffoldBackgroundColor: const Color(0xFFF7F7FB),
        inputDecorationTheme: InputDecorationTheme(
          filled: true, fillColor: Colors.white,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(16),
            borderSide: BorderSide.none),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(16),
            borderSide: const BorderSide(color: Color(0xFFE8E7F0))),
        )),
      darkTheme: ThemeData(useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: seed, brightness: Brightness.dark)),
      themeMode: ThemeMode.system,
      home: SessionGate(api: api ?? ChatApi()),
    );
  }
}

class SessionGate extends StatefulWidget {
  const SessionGate({super.key, required this.api});
  final ChatApi api;
  @override
  State<SessionGate> createState() => _SessionGateState();
}

class _SessionGateState extends State<SessionGate> {
  late Future<bool> _session;
  @override
  void initState() { super.initState(); _session = _restore(); }
  Future<bool> _restore() async {
    if (await widget.api.tokenStore.read() == null) return false;
    try { await widget.api.me(); return true; }
    on ChatApiException { await widget.api.logout(); return false; }
  }
  void _signedIn() => setState(() => _session = Future.value(true));
  void _signedOut() => setState(() => _session = Future.value(false));
  @override
  Widget build(BuildContext context) => FutureBuilder<bool>(
    future: _session,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return const Scaffold(body: Center(child: CircularProgressIndicator()));
      }
      return snapshot.data == true
        ? ConversationsPage(api: widget.api, onSignOut: _signedOut)
        : AuthPage(api: widget.api, onSignedIn: _signedIn);
    });
}

class AuthPage extends StatefulWidget {
  const AuthPage({super.key, required this.api, required this.onSignedIn});
  final ChatApi api;
  final VoidCallback onSignedIn;
  @override
  State<AuthPage> createState() => _AuthPageState();
}

class _AuthPageState extends State<AuthPage> {
  final _form = GlobalKey<FormState>();
  final _identifier = TextEditingController();
  final _displayName = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _register = false, _busy = false, _obscure = true;
  String? _error;

  @override
  void dispose() {
    _identifier.dispose(); _displayName.dispose(); _email.dispose(); _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() { _busy = true; _error = null; });
    try {
      if (_register) {
        await widget.api.register(username: _identifier.text.trim(),
          displayName: _displayName.text.trim(),
          email: _email.text.trim().isEmpty ? null : _email.text.trim(),
          password: _password.text);
      } else {
        await widget.api.login(identifier: _identifier.text.trim(), password: _password.text);
      }
      if (mounted) widget.onSignedIn();
    } on ChatApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(body: SafeArea(child: Center(child: SingleChildScrollView(
      padding: const EdgeInsets.all(24),
      child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 440),
        child: Form(key: _form, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(width: 68, height: 68, alignment: Alignment.center,
              decoration: BoxDecoration(color: theme.colorScheme.primary,
                borderRadius: BorderRadius.circular(22)),
              child: const Icon(Icons.forum_rounded, color: Colors.white, size: 34)),
            const SizedBox(height: 28),
            Text(_register ? 'Create your account' : 'Welcome back',
              style: theme.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Text(_register ? 'A better way to stay close to your people.'
              : 'Sign in to continue your conversations.',
              style: theme.textTheme.bodyLarge?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
            const SizedBox(height: 28),
            if (_register) ...[
              TextFormField(controller: _displayName, decoration: const InputDecoration(
                labelText: 'Display name', prefixIcon: Icon(Icons.badge_outlined)),
                validator: (v) => v == null || v.trim().isEmpty ? 'Enter your display name.' : null),
              const SizedBox(height: 14),
            ],
            TextFormField(controller: _identifier, decoration: InputDecoration(
              labelText: _register ? 'Username' : 'Username or email',
              prefixIcon: const Icon(Icons.person_outline_rounded)),
              validator: (v) {
                if (v == null || v.trim().isEmpty) return 'This field is required.';
                if (_register && !RegExp(r'^[a-zA-Z0-9_]{3,32}$').hasMatch(v.trim())) {
                  return 'Use 3–32 letters, numbers or underscores.';
                }
                return null;
              }),
            if (_register) ...[
              const SizedBox(height: 14),
              TextFormField(controller: _email, keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(labelText: 'Email (optional)',
                  prefixIcon: Icon(Icons.mail_outline_rounded))),
            ],
            const SizedBox(height: 14),
            TextFormField(controller: _password, obscureText: _obscure,
              decoration: InputDecoration(labelText: 'Password',
                prefixIcon: const Icon(Icons.lock_outline_rounded),
                suffixIcon: IconButton(onPressed: () => setState(() => _obscure = !_obscure),
                  icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined))),
              validator: (v) => v == null || v.length < 12
                ? 'Password must be at least 12 characters.'
                : v.length > 128 ? 'Password is too long.' : null),
            if (_error != null) ...[
              const SizedBox(height: 14),
              Text(_error!, style: TextStyle(color: theme.colorScheme.error)),
            ],
            const SizedBox(height: 22),
            FilledButton(onPressed: _busy ? null : _submit,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(54),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16))),
              child: _busy ? const SizedBox(width: 20, height: 20,
                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                : Text(_register ? 'Create account' : 'Sign in')),
            TextButton(onPressed: _busy ? null : () => setState(() {
              _register = !_register; _error = null;
            }), child: Text(_register ? 'Already have an account? Sign in'
              : 'New to Chat? Create an account')),
            const SizedBox(height: 16),
            Text('End-to-end encrypted messaging will be enabled after device key setup is implemented.',
              textAlign: TextAlign.center, style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant)),
          ]))),
    ))));
  }
}

class ConversationsPage extends StatefulWidget {
  const ConversationsPage({super.key, required this.api, required this.onSignOut});
  final ChatApi api;
  final VoidCallback onSignOut;
  @override
  State<ConversationsPage> createState() => _ConversationsPageState();
}

class _ConversationsPageState extends State<ConversationsPage> {
  late Future<List<Map<String, dynamic>>> _items;
  final _username = TextEditingController();
  bool _creating = false;
  @override
  void initState() { super.initState(); _items = widget.api.conversations(); }
  @override
  void dispose() { _username.dispose(); super.dispose(); }

  Future<void> _refresh() async {
    final next = widget.api.conversations();
    setState(() => _items = next);
    await next;
  }

  Future<void> _newChat() async {
    _username.clear();
    final name = await showDialog<String>(context: context, builder: (context) => AlertDialog(
      title: const Text('Start a conversation'),
      content: TextField(controller: _username, autofocus: true,
        decoration: const InputDecoration(labelText: 'Username'),
        onSubmitted: (v) => Navigator.pop(context, v.trim())),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(context, _username.text.trim()),
          child: const Text('Continue')),
      ]));
    if (name == null || name.isEmpty || !mounted) return;
    setState(() => _creating = true);
    try {
      await widget.api.createDirectConversation(name);
      await _refresh();
    } on ChatApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _creating = false); }
  }

  String _title(Map<String, dynamic> item) {
    final title = item['title'] as String?;
    if (title != null && title.isNotEmpty) return title;
    final memberships = item['memberships'];
    if (memberships is List) {
      final names = memberships.whereType<Map<String, dynamic>>()
        .map((m) => m['user']).whereType<Map<String, dynamic>>()
        .map((u) => u['displayName'] as String? ?? u['username'] as String? ?? '')
        .where((s) => s.isNotEmpty).toList();
      if (names.isNotEmpty) return names.join(', ');
    }
    return 'Conversation';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Chat', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(tooltip: 'Sign out', icon: const Icon(Icons.logout_rounded),
          onPressed: () async { await widget.api.logout(); widget.onSignOut(); })]),
      body: Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 760),
        child: Padding(padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Messages', style: theme.textTheme.headlineMedium?.copyWith(
              fontWeight: FontWeight.w800, letterSpacing: -1)),
            const SizedBox(height: 6),
            Text('Your conversations, all in one place.',
              style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
            const SizedBox(height: 20),
            Expanded(child: FutureBuilder<List<Map<String, dynamic>>>(future: _items,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done) {
                  return const Center(child: CircularProgressIndicator());
                }
                if (snapshot.hasError) return _EmptyState(icon: Icons.cloud_off_rounded,
                  title: 'Could not load conversations', subtitle: snapshot.error.toString(),
                  action: TextButton(onPressed: _refresh, child: const Text('Try again')));
                final list = snapshot.data ?? const [];
                if (list.isEmpty) return _EmptyState(icon: Icons.forum_rounded,
                  title: 'Your chats will appear here',
                  subtitle: 'Start a conversation to say hello.');
                return RefreshIndicator(onRefresh: _refresh, child: ListView.separated(
                  itemCount: list.length, separatorBuilder: (_, __) => const Divider(height: 1, indent: 76),
                  itemBuilder: (context, i) {
                    final title = _title(list[i]);
                    return ListTile(contentPadding: const EdgeInsets.symmetric(vertical: 8),
                      leading: CircleAvatar(radius: 25, backgroundColor: theme.colorScheme.primaryContainer,
                        child: Text(title.isEmpty ? '?' : title.substring(0, 1).toUpperCase(),
                          style: TextStyle(color: theme.colorScheme.primary, fontWeight: FontWeight.bold))),
                      title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: const Text('Conversation · message encryption setup pending'),
                      trailing: const Icon(Icons.chevron_right_rounded),
                      onTap: () => Navigator.of(context).push(MaterialPageRoute(
                        builder: (_) => ChatThreadPage(api: widget.api, conversation: {...list[i], 'title': title}),
                      )));
                  }));
              })),
          ])))),
      floatingActionButton: FloatingActionButton.extended(onPressed: _creating ? null : _newChat,
        icon: _creating ? const SizedBox(width: 18, height: 18,
          child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
          : const Icon(Icons.edit_rounded), label: const Text('New chat')),
    );
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({required this.icon, required this.title, required this.subtitle, this.action});
  final IconData icon;
  final String title, subtitle;
  final Widget? action;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
      Container(width: 76, height: 76, decoration: BoxDecoration(
        color: theme.colorScheme.primaryContainer, borderRadius: BorderRadius.circular(26)),
        child: Icon(icon, size: 36, color: theme.colorScheme.primary)),
      const SizedBox(height: 18),
      Text(title, style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
        textAlign: TextAlign.center),
      const SizedBox(height: 6),
      Text(subtitle, style: theme.textTheme.bodyMedium?.copyWith(
        color: theme.colorScheme.onSurfaceVariant), textAlign: TextAlign.center),
      if (action != null) action!,
    ]));
  }
}
