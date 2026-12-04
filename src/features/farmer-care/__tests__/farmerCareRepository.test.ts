import type { DatabaseSync } from 'node:sqlite';

import type { CaneGuardDatabase } from '@/database/database';
import {
  applyFarmerInquiryRemoteState,
  deleteCachedFarmerAdvisoriesForOwner,
  deleteFarmerCareForOwner,
  countUnsentFarmerInquiries,
  deleteUnsentFarmerInquiry,
  enqueueFarmerInquiry,
  enqueueFarmerInquiryPhoto,
  findFarmerInquiryPhotoSendCandidates,
  listFarmerInquiryPhotos,
  markFarmerInquiryPhotoFailed,
  markFarmerInquiryPhotoSent,
  markFarmerInquiryPhotoSyncing,
  deleteUnsentFarmerInquiryPhoto,
  retryFarmerInquiryPhoto,
  findFarmerInquiryForChain,
  findFarmerInquirySendCandidates,
  listFarmerAdvisories,
  listFarmerInquiries,
  markFarmerInquirySent,
  markFarmerInquirySyncing,
  markFarmerInquiryWaiting,
  rememberFarmerInquiryPhotoRefusal,
  replaceFarmerAdvisories,
  resolveScanChainId,
} from '@/features/farmer-care/data/farmerCareRepository';
import { subscribeSyncRecords } from '@/features/sync/services/syncEvents';
import { inquiryStage } from '@/features/farmer-care/domain/farmerCareTypes';
import { FARMER_A, FARMER_B, insertScan, openFarmerTestDatabase } from '../../../../test/farmerCareTestDatabase';

const FIRST = '11111111-1111-4111-8111-111111111111';
const AGAIN = '22222222-2222-4222-8222-222222222222';
const AGAIN_2 = '33333333-3333-4333-8333-333333333333';
const REQ_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const REQ_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

describe('farmerCareRepository', () => {
  let database: CaneGuardDatabase;
  let native: DatabaseSync;

  beforeEach(() => {
    ({ database, native } = openFarmerTestDatabase());
    insertScan(database, { id: FIRST, owner: FARMER_A });
    insertScan(database, { id: AGAIN, owner: FARMER_A, followsUpScanId: FIRST, createdAt: '2026-11-27T01:00:00.000Z' });
    insertScan(database, { id: AGAIN_2, owner: FARMER_A, followsUpScanId: AGAIN, createdAt: '2026-11-28T01:00:00.000Z' });
  });
  afterEach(() => native.close());

  // Proves: an open Ask-the-office screen is told when a request is saved and when the office replies.
  it('announces a saved request and an office reply so open screens re-render', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeSyncRecords(listener);
    try {
      expect(enqueue(REQ_1, FIRST).created).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);

      // Asking again while the first is open changes nothing, so nothing is announced.
      expect(enqueue(REQ_2, FIRST).created).toBe(false);
      expect(listener).toHaveBeenCalledTimes(1);

      markFarmerInquirySyncing(database, FARMER_A, REQ_1, '2026-11-28T02:01:00.000Z', '2026-11-28T01:00:00.000Z');
      markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'remote-1', status: 'new', replies: [] }, '2026-11-28T02:02:00.000Z');
      listener.mockClear();

      applyFarmerInquiryRemoteState(database, FARMER_A, 'remote-1', { status: 'replied', replies: [] }, '2026-11-28T03:00:00.000Z');
      expect(listener).toHaveBeenCalledTimes(1);
      applyFarmerInquiryRemoteState(database, FARMER_A, 'unknown-remote', { status: 'replied', replies: [] }, '2026-11-28T03:00:00.000Z');
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  const enqueue = (id: string, scanRecordId: string, owner = FARMER_A) =>
    enqueueFarmerInquiry(database, {
      id,
      ownerIdentity: owner,
      scanRecordId,
      barangay: 'Aga',
      landmark: '  Tabing sapa ',
      concern: 'spreading',
      aiLabel: 'smut',
      aiConfidencePercent: 91,
      createdAt: '2026-11-28T02:00:00.000Z',
    });

  it('resolves a Check Again chain to its first scan, and refuses someone else\'s scan', () => {
    expect(resolveScanChainId(database, FARMER_A, AGAIN_2)).toBe(FIRST);
    expect(resolveScanChainId(database, FARMER_A, FIRST)).toBe(FIRST);
    expect(resolveScanChainId(database, FARMER_B, FIRST)).toBeNull();
    expect(() => enqueue(REQ_1, FIRST, FARMER_B)).toThrow(/not found/);
  });

  it('queues a request against the plant, trims the landmark and starts it as waiting', () => {
    const { item, created } = enqueue(REQ_1, AGAIN_2);
    expect(created).toBe(true);
    expect(item).toMatchObject({ scanChainId: FIRST, landmark: 'Tabing sapa', syncStatus: 'pending', remoteId: null });
    expect(inquiryStage(item)).toBe('queued');
  });

  it('keeps one live request per plant and allows another once the office has replied', () => {
    const first = enqueue(REQ_1, FIRST);
    const again = enqueue(REQ_2, AGAIN);
    expect(again.created).toBe(false);
    expect(again.item.id).toBe(first.item.id);

    markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'r1', status: 'replied', replies: [] }, '2026-11-28T03:00:00.000Z');
    const next = enqueue(REQ_2, AGAIN_2);
    expect(next.created).toBe(true);
    expect(findFarmerInquiryForChain(database, FARMER_A, FIRST)?.id).toBe(REQ_2);
  });

  it('only offers waiting requests that have cooled down, and recovers one left sending', () => {
    enqueue(REQ_1, FIRST);
    const now = Date.parse('2026-11-28T03:00:00.000Z');
    expect(findFarmerInquirySendCandidates(database, FARMER_A, { nowMs: now }).map((row) => row.id)).toEqual([REQ_1]);

    const stale = new Date(now - 5 * 60_000).toISOString();
    expect(markFarmerInquirySyncing(database, FARMER_A, REQ_1, new Date(now).toISOString(), stale)).toBe(true);
    // Already claimed: a second send cannot take it.
    expect(markFarmerInquirySyncing(database, FARMER_A, REQ_1, new Date(now + 1000).toISOString(), stale)).toBe(false);
    expect(findFarmerInquirySendCandidates(database, FARMER_A, { nowMs: now + 1000 })).toEqual([]);
    // A closed app left it "sending": it comes back after the stale window.
    expect(findFarmerInquirySendCandidates(database, FARMER_A, { nowMs: now + 6 * 60_000 }).map((row) => row.id)).toEqual([REQ_1]);

    markFarmerInquiryWaiting(database, FARMER_A, REQ_1, 'NETWORK_UNAVAILABLE', new Date(now).toISOString());
    expect(findFarmerInquirySendCandidates(database, FARMER_A, { nowMs: now + 10_000 })).toEqual([]);
    expect(findFarmerInquirySendCandidates(database, FARMER_A, { nowMs: now + 61_000 }).map((row) => row.id)).toEqual([REQ_1]);
  });

  it('mirrors the office stage onto a sent request', () => {
    enqueue(REQ_1, FIRST);
    markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'r1', status: 'new', replies: [] }, '2026-11-28T03:00:00.000Z');
    expect(inquiryStage(listFarmerInquiries(database, FARMER_A)[0])).toBe('sent');
    markFarmerInquirySent(
      database,
      FARMER_A,
      REQ_1,
      { remoteId: 'r1', status: 'replied', replies: [{ id: 'x', kind: 'note', body: 'Salamat', advisoryTitle: null, createdAt: null }] },
      '2026-11-28T04:00:00.000Z',
    );
    const [row] = listFarmerInquiries(database, FARMER_A);
    expect(inquiryStage(row)).toBe('advice');
    expect(row.replies[0].body).toBe('Salamat');
  });

  it('removes only an unsent request', () => {
    enqueue(REQ_1, FIRST);
    expect(deleteUnsentFarmerInquiry(database, FARMER_A, REQ_1)).toBe(true);
    enqueue(REQ_2, FIRST);
    markFarmerInquirySent(database, FARMER_A, REQ_2, { remoteId: 'r2', status: 'new', replies: [] }, '2026-11-28T03:00:00.000Z');
    expect(deleteUnsentFarmerInquiry(database, FARMER_A, REQ_2)).toBe(false);
    expect(listFarmerInquiries(database, FARMER_A)).toHaveLength(1);
  });

  it('keeps each farmer\'s requests and guidance to that farmer', () => {
    insertScan(database, { id: 'b-scan', owner: FARMER_B });
    enqueue(REQ_1, FIRST);
    enqueueFarmerInquiry(database, { id: REQ_2, ownerIdentity: FARMER_B, scanRecordId: 'b-scan', barangay: 'Banilad', createdAt: '2026-11-28T02:00:00.000Z' });
    const advisory = { remoteId: 'adv-1', headlineTl: 'Paalala', headlineEn: 'Reminder', bodyTl: 'Tl', bodyEn: 'En', publishedAt: '2026-11-28T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z' };
    replaceFarmerAdvisories(database, FARMER_A, [advisory], '2026-11-28T05:00:00.000Z');

    expect(listFarmerInquiries(database, FARMER_A).map((row) => row.id)).toEqual([REQ_1]);
    expect(listFarmerInquiries(database, FARMER_B).map((row) => row.id)).toEqual([REQ_2]);
    expect(listFarmerAdvisories(database, FARMER_A)).toHaveLength(1);
    expect(listFarmerAdvisories(database, FARMER_B)).toHaveLength(0);
  });

  it('makes the guidance cache match what the office publishes now, and hides expired guidance', () => {
    const make = (remoteId: string, expiresAt: string) => ({ remoteId, headlineTl: 'T', headlineEn: 'E', bodyTl: 'T', bodyEn: 'E', publishedAt: '2026-11-28T00:00:00.000Z', expiresAt });
    replaceFarmerAdvisories(database, FARMER_A, [make('a', '2099-01-01T00:00:00.000Z'), make('b', '2099-01-01T00:00:00.000Z')], '2026-11-28T05:00:00.000Z');
    replaceFarmerAdvisories(database, FARMER_A, [make('b', '2099-02-01T00:00:00.000Z'), make('c', '2020-01-01T00:00:00.000Z')], '2026-11-28T06:00:00.000Z');
    expect(listFarmerAdvisories(database, FARMER_A).map((row) => row.remoteId)).toEqual(['b']);
    replaceFarmerAdvisories(database, FARMER_A, [], '2026-11-28T07:00:00.000Z');
    expect(listFarmerAdvisories(database, FARMER_A)).toEqual([]);
  });

  it('wipes everything for one owner, or only the downloaded guidance, without touching another farmer', () => {
    insertScan(database, { id: 'b-scan', owner: FARMER_B });
    enqueue(REQ_1, FIRST);
    enqueueFarmerInquiry(database, { id: REQ_2, ownerIdentity: FARMER_B, scanRecordId: 'b-scan', barangay: 'Banilad', createdAt: '2026-11-28T02:00:00.000Z' });
    const advisory = { remoteId: 'adv-1', headlineTl: 'T', headlineEn: 'E', bodyTl: 'T', bodyEn: 'E', publishedAt: '2026-11-28T00:00:00.000Z', expiresAt: '2099-01-01T00:00:00.000Z' };
    replaceFarmerAdvisories(database, FARMER_A, [advisory], '2026-11-28T05:00:00.000Z');
    replaceFarmerAdvisories(database, FARMER_B, [advisory], '2026-11-28T05:00:00.000Z');

    expect(deleteCachedFarmerAdvisoriesForOwner(database, FARMER_A)).toBe(1);
    expect(listFarmerInquiries(database, FARMER_A)).toHaveLength(1);
    expect(deleteFarmerCareForOwner(database, FARMER_A)).toBe(1);
    expect(listFarmerInquiries(database, FARMER_A)).toHaveLength(0);
    expect(listFarmerInquiries(database, FARMER_B)).toHaveLength(1);
    expect(listFarmerAdvisories(database, FARMER_B)).toHaveLength(1);
  });

  describe('follow-up photos', () => {
    const PHOTO_1 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const PHOTO_2 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const photoInput = (id: string, scanRecordId: string, inquiryId = REQ_1) => ({
      id, ownerIdentity: FARMER_A, inquiryId, scanRecordId, createdAt: '2026-11-28T03:00:00.000Z',
    });

    it('queues a later scan of the same plant once, and refuses the request\'s own photo or another plant', () => {
      enqueue(REQ_1, FIRST);
      expect(enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN))).toMatchObject({ created: true });
      // Same scan again: the first row comes back, nothing is duplicated.
      expect(enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_2, AGAIN))).toMatchObject({
        created: false,
        item: { id: PHOTO_1 },
      });
      expect(listFarmerInquiryPhotos(database, FARMER_A)).toHaveLength(1);
      // The first scan's photo travelled with the request itself.
      expect(() => enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_2, FIRST))).toThrow();
      insertScan(database, { id: 'other-plant', owner: FARMER_A });
      expect(() => enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_2, 'other-plant'))).toThrow();
    });

    it('does not queue a photo for a request the office has answered', () => {
      enqueue(REQ_1, FIRST);
      markFarmerInquirySyncing(database, FARMER_A, REQ_1, '2026-11-28T02:01:00.000Z', '2026-11-28T01:00:00.000Z');
      markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'remote-1', status: 'replied', replies: [] }, '2026-11-28T02:02:00.000Z');
      expect(() => enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN))).toThrow();
    });

    it('offers a photo for sending only once the office holds its request', () => {
      enqueue(REQ_1, FIRST);
      enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN));
      const now = Date.parse('2026-11-28T04:00:00.000Z');
      expect(findFarmerInquiryPhotoSendCandidates(database, FARMER_A, { nowMs: now })).toEqual([]);

      markFarmerInquirySyncing(database, FARMER_A, REQ_1, '2026-11-28T02:01:00.000Z', '2026-11-28T01:00:00.000Z');
      markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'remote-1', status: 'new', replies: [] }, '2026-11-28T02:02:00.000Z');
      expect(findFarmerInquiryPhotoSendCandidates(database, FARMER_A, { nowMs: now })).toMatchObject([
        { photo: { id: PHOTO_1 }, remoteInquiryId: 'remote-1' },
      ]);
    });

    it('counts a waiting photo as unsent, and stops counting once it is sent or refused', () => {
      enqueue(REQ_1, FIRST);
      markFarmerInquirySyncing(database, FARMER_A, REQ_1, '2026-11-28T02:01:00.000Z', '2026-11-28T01:00:00.000Z');
      markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'remote-1', status: 'new', replies: [] }, '2026-11-28T02:02:00.000Z');
      expect(countUnsentFarmerInquiries(database, FARMER_A)).toBe(0);

      enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN));
      expect(countUnsentFarmerInquiries(database, FARMER_A)).toBe(1);
      expect(markFarmerInquiryPhotoSyncing(database, FARMER_A, PHOTO_1, '2026-11-28T04:00:00.000Z', '2026-11-28T03:00:00.000Z')).toBe(true);
      // Claimed: a second claim fails while it is fresh.
      expect(markFarmerInquiryPhotoSyncing(database, FARMER_A, PHOTO_1, '2026-11-28T04:00:01.000Z', '2026-11-28T03:00:00.000Z')).toBe(false);
      markFarmerInquiryPhotoFailed(database, FARMER_A, PHOTO_1, 'PHOTO_LIMIT', '2026-11-28T04:01:00.000Z');
      expect(countUnsentFarmerInquiries(database, FARMER_A)).toBe(0);
      expect(listFarmerInquiryPhotos(database, FARMER_A)[0]).toMatchObject({ syncStatus: 'failed', lastSyncErrorCode: 'PHOTO_LIMIT' });
      markFarmerInquiryPhotoSent(database, FARMER_A, PHOTO_1, '2026-11-28T04:02:00.000Z');
      expect(listFarmerInquiryPhotos(database, FARMER_A)[0]).toMatchObject({ syncStatus: 'synced', lastSyncErrorCode: null });
    });

    it('puts only a failed photo back in the queue, and lets a failed one be removed', () => {
      enqueue(REQ_1, FIRST);
      enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN));
      const at = '2026-11-28T04:05:00.000Z';
      // A queued photo is not "failed": nothing to retry.
      expect(retryFarmerInquiryPhoto(database, FARMER_A, PHOTO_1, at)).toBe(false);

      markFarmerInquiryPhotoFailed(database, FARMER_A, PHOTO_1, 'IMAGE_MISSING', at);
      expect(retryFarmerInquiryPhoto(database, FARMER_A, PHOTO_1, at)).toBe(true);
      expect(listFarmerInquiryPhotos(database, FARMER_A)[0]).toMatchObject({ syncStatus: 'pending', lastSyncErrorCode: null });

      markFarmerInquiryPhotoFailed(database, FARMER_A, PHOTO_1, 'INQUIRY_GONE', at);
      expect(deleteUnsentFarmerInquiryPhoto(database, FARMER_A, PHOTO_1)).toBe(true);
      expect(listFarmerInquiryPhotos(database, FARMER_A)).toEqual([]);
    });

    it('removes a request\'s photos with it, and with the whole local care record', () => {
      enqueue(REQ_1, FIRST);
      enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN));
      expect(deleteUnsentFarmerInquiry(database, FARMER_A, REQ_1)).toBe(true);
      expect(listFarmerInquiryPhotos(database, FARMER_A)).toEqual([]);

      enqueue(REQ_2, FIRST);
      enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_2, AGAIN, REQ_2));
      deleteFarmerCareForOwner(database, FARMER_A);
      expect(listFarmerInquiryPhotos(database, FARMER_A)).toEqual([]);
    });

    describe('final refusal memory', () => {
      const sendToOffice = () => {
        enqueue(REQ_1, FIRST);
        markFarmerInquirySyncing(database, FARMER_A, REQ_1, '2026-11-28T02:01:00.000Z', '2026-11-28T01:00:00.000Z');
        markFarmerInquirySent(database, FARMER_A, REQ_1, { remoteId: 'remote-1', status: 'new', replies: [] }, '2026-11-28T02:02:00.000Z');
      };
      const refusal = () => listFarmerInquiries(database, FARMER_A)[0].photoRefusalCode;
      const remote = (photoCount: number | null | undefined) =>
        applyFarmerInquiryRemoteState(database, FARMER_A, 'remote-1', { status: 'reviewing', replies: [], photoCount }, '2026-11-28T04:00:00.000Z');

      it('outlives the removed photo and stops another from being queued', () => {
        sendToOffice();
        enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_1, AGAIN));
        markFarmerInquiryPhotoFailed(database, FARMER_A, PHOTO_1, 'PHOTO_LIMIT', '2026-11-28T03:05:00.000Z');
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_1, 'PHOTO_LIMIT');
        expect(deleteUnsentFarmerInquiryPhoto(database, FARMER_A, PHOTO_1)).toBe(true);

        // A fresh read (as after a restart) still has it; the request itself still looks open.
        expect(listFarmerInquiryPhotos(database, FARMER_A)).toEqual([]);
        expect(refusal()).toBe('PHOTO_LIMIT');
        expect(listFarmerInquiries(database, FARMER_A)[0]).toMatchObject({ syncStatus: 'synced', remoteStatus: 'new' });
        expect(() => enqueueFarmerInquiryPhoto(database, photoInput(PHOTO_2, AGAIN))).toThrow();
      });

      it('ignores a code that is not a final photo refusal', () => {
        sendToOffice();
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_1, 'NETWORK_UNAVAILABLE');
        expect(refusal()).toBeNull();
      });

      it('clears a photo-limit refusal only when the office shows fewer than two photos', () => {
        sendToOffice();
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_1, 'PHOTO_LIMIT');
        remote(2);
        expect(refusal()).toBe('PHOTO_LIMIT');
        remote(null);
        expect(refusal()).toBe('PHOTO_LIMIT');
        remote(undefined);
        expect(refusal()).toBe('PHOTO_LIMIT');
        remote(1);
        expect(refusal()).toBeNull();
      });

      it.each(['INQUIRY_CLOSED', 'INQUIRY_GONE'])('never clears %s from a server sync', (code) => {
        sendToOffice();
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_1, code);
        remote(0);
        expect(refusal()).toBe(code);
      });

      it('is gone with the request, and with the owner\'s whole care record', () => {
        sendToOffice();
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_1, 'INQUIRY_CLOSED');
        insertScan(database, { id: 'plant-2', owner: FARMER_A });
        enqueue(REQ_2, 'plant-2');
        rememberFarmerInquiryPhotoRefusal(database, FARMER_A, REQ_2, 'PHOTO_LIMIT');
        expect(deleteUnsentFarmerInquiry(database, FARMER_A, REQ_2)).toBe(true);
        expect(listFarmerInquiries(database, FARMER_A).map((item) => item.id)).toEqual([REQ_1]);
        expect(deleteFarmerCareForOwner(database, FARMER_A)).toBe(1);
        expect(listFarmerInquiries(database, FARMER_A)).toEqual([]);
      });
    });
  });
});
