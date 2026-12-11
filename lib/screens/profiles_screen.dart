import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

import '../bloc/dnd/dnd_bloc.dart';
import '../bloc/dnd/dnd_event.dart';
import '../bloc/dnd/dnd_state.dart';
import '../core/models.dart';
import '../core/tokens.dart';
import '../widgets/widgets.dart';
import 'profile_editor_screen.dart';

class ProfilesScreen extends StatefulWidget {
  const ProfilesScreen({super.key});

  @override
  State<ProfilesScreen> createState() => _ProfilesScreenState();
}

class _ProfilesScreenState extends State<ProfilesScreen> {
  @override
  void initState() {
    super.initState();
    context.read<DndBloc>().add(const DndLoadRequested());
  }

  void _open([DndProfile? profile]) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ProfileEditorScreen(profile: profile),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<DndBloc, DndState>(
      builder: (context, state) {
        if (state is DndError) {
          return Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(Space.s24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(Icons.cloud_off_outlined, size: 56),
                  const SizedBox(height: Space.s16),
                  Text(
                    'Profiles unavailable',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const SizedBox(height: Space.s12),
                  Text(state.message, textAlign: TextAlign.center),
                  const SizedBox(height: Space.s24),
                  FilledButton.icon(
                    onPressed: () {
                      context.read<DndBloc>().add(const DndLoadRequested());
                    },
                    icon: const Icon(Icons.refresh),
                    label: const Text('Try Again'),
                  ),
                ],
              ),
            ),
          );
        }

        if (state is! DndLoaded) {
          return const Center(child: CircularProgressIndicator());
        }

        final profiles = state.profiles;

        return RefreshIndicator(
          onRefresh: () async {
            final bloc = context.read<DndBloc>();

            final completed = bloc.stream.firstWhere(
              (state) => state is DndLoaded || state is DndError,
            );

            bloc.add(const DndLoadRequested());
            await completed;
          },
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
              Space.s24,
              Space.s16,
              Space.s24,
              Space.s24,
            ),
            children: [
              ScreenHeader(
                title: 'Profiles',
                subtitle:
                    '${profiles.length} profiles, ${state.activeCount} active',
                onAdd: () => _open(),
              ),
              const SizedBox(height: Space.s24),
              if (profiles.isEmpty)
                const Padding(
                  padding: EdgeInsets.all(Space.s24),
                  child: Text(
                    'No profiles yet. Create your first profile.',
                    textAlign: TextAlign.center,
                  ),
                ),
              for (final profile in profiles) ...[
                ProfileCard(
                  profile: profile,
                  onTap: () => _open(profile),
                  onChanged: (value) {
                    context.read<DndBloc>().add(
                      DndToggleProfileRequested(
                        profileId: profile.id,
                        active: value,
                      ),
                    );
                  },
                ),
                const SizedBox(height: Space.s12),
              ],
              const SizedBox(height: Space.s12),
              AppButton(
                'Create a profile',
                type: AppButtonType.secondary,
                onPressed: () => _open(),
              ),
            ],
          ),
        );
      },
    );
  }
}
