/* global describe, expect, it */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { acquireDeviceLane } = require('../validation-device-lane');

describe('approved exclusive Android validation lane', () => {
  it('refuses a second owner and permits a new owner after release', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'caneguard-lane-test-'));
    const lockPath = path.join(directory, 'lane.lock');
    let first;
    let second;
    try {
      first = await acquireDeviceLane({ lockPath });
      await expect(acquireDeviceLane({ lockPath })).rejects.toThrow('lane is unavailable');
      await first.release();
      first = null;
      second = await acquireDeviceLane({ lockPath });
    } finally {
      if (first) await first.release();
      if (second) await second.release();
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
