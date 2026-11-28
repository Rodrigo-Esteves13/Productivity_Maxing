import { describe, expect, it } from 'vitest';
import type { FriendEntry } from '../api/socialService';
import type { FriendNoteListItem } from '../api/socialNotesService';
import { ALL_AREAS, appendNotesPage, filterNotesByArea, sortFriendNotes, sortFriends } from './socialLists';

const friend = (name: string | null, since: string): FriendEntry => ({
  friendshipId: name ?? 'x', userId: name ?? 'x', name, avatarUrl: null, since,
});
const note = (id: string, title: string, date: string, areaId: string, areaName: string): FriendNoteListItem => ({
  id, title, entryType: 'NOTE', classNumber: null, date, areaId, areaName, areaColor: null,
});

describe('sortFriends', () => {
  const list = [friend('Zé', '2024-01-01'), friend('ana', '2025-01-01'), friend(null, '2023-01-01')];
  it('by name, no name first', () => {
    expect(sortFriends(list, 'name').map((f) => f.name)).toEqual([null, 'ana', 'Zé']);
  });
  it('por mais recente', () => {
    expect(sortFriends(list, 'recent').map((f) => f.name)).toEqual(['ana', 'Zé', null]);
  });
  it('does not change the original', () => {
    sortFriends(list, 'name');
    expect(list[0].name).toBe('Zé');
  });
});

describe('friend notes', () => {
  const entries = [
    note('1', 'b', '2024-01-01', 'a1', 'Fisica'),
    note('2', 'A', '2025-01-01', 'a2', 'Algebra'),
    note('3', 'c', '2023-01-01', 'a1', 'Fisica'),
  ];
  it('ordena', () => {
    expect(sortFriendNotes(entries, 'newest').map((e) => e.id)).toEqual(['2', '1', '3']);
    expect(sortFriendNotes(entries, 'oldest').map((e) => e.id)).toEqual(['3', '1', '2']);
    expect(sortFriendNotes(entries, 'title').map((e) => e.id)).toEqual(['2', '1', '3']);
  });
  it('filters by course', () => {
    expect(filterNotesByArea(entries, ALL_AREAS)).toHaveLength(3);
    expect(filterNotesByArea(entries, 'a1').map((e) => e.id)).toEqual(['1', '3']);
  });
  it('appends the next page without repeating notes', () => {
    const page = (ids: string[], nextCursor: string | null) => ({
      ownerName: 'Ana',
      entries: entries.filter((e) => ids.includes(e.id)),
      nextCursor,
      total: entries.length,
      areas: [],
    });
    const merged = appendNotesPage(page(['1', '2'], '2'), page(['2', '3'], null));
    expect(merged.entries.map((e) => e.id)).toEqual(['1', '2', '3']);
    expect(merged.nextCursor).toBeNull();
  });
});
