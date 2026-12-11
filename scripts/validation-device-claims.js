function readStatus(run, serial, stale) {
  const args = ['device', 'status', '--platform', 'android', '--serial', serial];
  if (stale) args.push('--stale');
  args.push('--json');
  const result = run('agent-device', args);
  if (!result.ok) throw new Error('Agent Device could not inspect the selected emulator claim.');
  let body;
  try {
    body = JSON.parse(result.stdout);
  } catch {
    throw new Error('Agent Device returned an unreadable claim response.');
  }
  const data = body?.data;
  if (body?.success !== true || !Array.isArray(data?.claims) || !Array.isArray(data?.devices)) {
    throw new Error('Agent Device returned an incomplete claim response.');
  }
  return data;
}

function printable(value) {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 300)
    : 'unknown';
}

function requireUnclaimedEmulator(run, serial) {
  if (!/^emulator-\d+$/.test(serial)) throw new Error('Claim inspection requires an emulator serial.');
  const active = readStatus(run, serial, false);
  const stale = readStatus(run, serial, true);
  if (!Number.isInteger(active.hiddenStaleClaims) || active.hiddenStaleClaims !== stale.claims.length) {
    throw new Error('The emulator claim status changed or is ambiguous. Coordinate with the device owner.');
  }
  const claims = [...active.claims, ...stale.claims];
  if (claims.length || active.devices.some((device) => device.acquirable !== true)) {
    const details = claims.map((claim) => {
      const owner = claim.owner ?? {};
      return `classification=${printable(claim.classification)} session=${printable(owner.session)} pid=${printable(owner.pid)} stateDir=${printable(owner.stateDir)} workspace=${printable(owner.workspace)}`;
    });
    throw new Error('The emulator has a foreign or stale claim. Coordinate its release with the device owner.' +
      (details.length ? '\n' + details.join('\n') : ' Agent Device did not supply owner details.'));
  }
}

module.exports = { readStatus, requireUnclaimedEmulator };
