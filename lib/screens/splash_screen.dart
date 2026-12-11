import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../bloc/auth/auth_bloc.dart';
import '../bloc/auth/auth_event.dart';
import '../bloc/auth/auth_state.dart';
import '../core/models.dart';
import '../core/tokens.dart';
import 'app_shell.dart';
import 'auth/phone_login_screen.dart';
import 'auth/profile_form_screen.dart';

/// App entry gate powered by BloC: checks auth status and dynamically routes
/// to Phone Login, Profile Setup Form, or Dashboard.
class AuthGate extends StatefulWidget {
  const AuthGate({super.key});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  @override
  void initState() {
    super.initState();

    final auth = context.read<AuthBloc>();

    if (auth.state is AuthInitial) {
      auth.add(const AuthCheckRequested());
    }
  }

  @override
  Widget build(BuildContext context) {
    final c = context.dnd;

    return BlocBuilder<AuthBloc, AuthBlocState>(
      buildWhen: (previous, current) {
        // Only trigger full-screen route switches on significant auth state changes.
        // Transient operational states (AuthLoading, AuthOtpSentState, AuthFailureState)
        // are handled locally by PhoneLoginScreen & OtpVerificationScreen.
        return current is AuthInitial ||
            current is AuthSessionCheckFailed ||
            (current is AuthLoading &&
                current.message == 'Checking session...') ||
            current is AuthUnauthenticated ||
            current is AuthNeedsProfileFormState ||
            current is AuthenticatedState;
      },
      builder: (context, state) {
        return switch (state) {
          AuthInitial() ||
          AuthLoading(message: 'Checking session...') => Scaffold(
            backgroundColor: c.canvas,
            body: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(Space.s24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Container(
                      width: 88,
                      height: 88,
                      decoration: BoxDecoration(
                        color: c.accentTint,
                        shape: BoxShape.circle,
                      ),
                      child: Icon(DndIcons.moon, size: 44, color: c.accent),
                    ),
                    const SizedBox(height: Space.s24),
                    Text('Master DND', style: context.text.displayLarge),
                    const SizedBox(height: Space.s16),
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.5,
                        color: c.accent,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          AuthSessionCheckFailed() => Scaffold(
            backgroundColor: c.canvas,
            body: SafeArea(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(Space.s24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.cloud_off_outlined, size: 64, color: c.accent),
                      const SizedBox(height: Space.s24),
                      Text(
                        'Connection unavailable',
                        textAlign: TextAlign.center,
                        style: context.text.titleLarge,
                      ),
                      const SizedBox(height: Space.s12),
                      Text(
                        'We could not verify your session. '
                        'Check your internet connection and try again.',
                        textAlign: TextAlign.center,
                        style: context.text.bodyMedium,
                      ),
                      const SizedBox(height: Space.s24),
                      FilledButton.icon(
                        onPressed: () {
                          context.read<AuthBloc>().add(
                            const AuthCheckRequested(),
                          );
                        },
                        icon: const Icon(Icons.refresh),
                        label: const Text('Try Again'),
                      ),
                      TextButton(
                        onPressed: () {
                          context.read<AuthBloc>().add(
                            const AuthLogoutRequested(),
                          );
                        },
                        child: const Text('Sign Out'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          AuthNeedsProfileFormState() => const ProfileFormScreen(),
          AuthenticatedState() => const AppShell(),
          _ => const PhoneLoginScreen(),
        };
      },
    );
  }
}
