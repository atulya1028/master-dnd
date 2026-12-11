import 'package:flutter_bloc/flutter_bloc.dart';

import '../../core/api_service.dart';
import 'dnd_event.dart';
import 'dnd_state.dart';

class DndBloc extends Bloc<DndEvent, DndState> {
  DndBloc({ApiService? apiService})
    : _api = apiService ?? ApiService.instance,
      super(const DndInitial()) {
    on<DndLoadRequested>(_onLoadRequested);
    on<DndToggleProfileRequested>(_onToggleProfileRequested);
    on<DndSaveProfileRequested>(_onSaveProfileRequested);
    on<DndDeleteProfileRequested>(_onDeleteProfileRequested);
  }

  final ApiService _api;

  Future<void> _onLoadRequested(
    DndLoadRequested event,
    Emitter<DndState> emit,
  ) async {
    emit(const DndLoading());

    try {
      final profiles = await _api.getProfiles();
      emit(DndLoaded(profiles: profiles));
    } catch (_) {
      emit(
        const DndError(
          'Unable to load profiles. Check your connection and retry.',
        ),
      );
    }
  }

  Future<void> _onToggleProfileRequested(
    DndToggleProfileRequested event,
    Emitter<DndState> emit,
  ) async {
    final current = state;

    if (current is! DndLoaded) return;

    final target = current.profiles
        .where((profile) => profile.id == event.profileId)
        .firstOrNull;

    if (target == null) return;

    try {
      await _api.updateDndProfile(target.copyWith(active: event.active));

      add(const DndLoadRequested());
    } catch (_) {
      emit(
        const DndError(
          'Profile update could not be confirmed. Refresh and retry.',
        ),
      );
    }
  }

  Future<void> _onSaveProfileRequested(
    DndSaveProfileRequested event,
    Emitter<DndState> emit,
  ) async {
    var success = false;

    try {
      if (event.profile.id.isEmpty) {
        final created = await _api.createDndProfile(event.profile);

        if (created == null) {
          throw Exception('Profile creation failed');
        }
      } else {
        await _api.updateDndProfile(event.profile);
      }

      success = true;
      add(const DndLoadRequested());
    } catch (_) {
      emit(
        const DndError(
          'Profile save could not be confirmed. Refresh before retrying.',
        ),
      );
    } finally {
      event.onCompleted?.call(success);
    }
  }

  Future<void> _onDeleteProfileRequested(
    DndDeleteProfileRequested event,
    Emitter<DndState> emit,
  ) async {
    var success = false;

    try {
      final deleted = await _api.deleteDndProfile(event.profileId);

      if (!deleted) {
        throw Exception('Profile deletion failed');
      }

      success = true;
      add(const DndLoadRequested());
    } catch (_) {
      emit(
        const DndError(
          'Profile deletion could not be confirmed. Refresh and retry.',
        ),
      );
    } finally {
      event.onCompleted?.call(success);
    }
  }
}
