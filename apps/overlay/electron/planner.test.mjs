import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const { pickTeam, plannerLink } = createRequire(import.meta.url)('./planner.cjs');

const A = { teamId: 'a', teamName: 'Team A' }, B = { teamId: 'b', teamName: 'Team B' };
const origin = 'https://planner.example.org';
const status = (code) => Object.assign(Error('refused'), { status: code });

/** A planner with a device that is paired (or not) and the app's settings around the link. */
function setup({ paired = true, team = null, saved = origin } = {}) {
  const device = {
    paired,
    teams: vi.fn(async () => [A, B]),
    live: vi.fn(async () => ({})),
    beginPair: vi.fn(async () => ({ deviceCode: 'code' })),
    finishPair: vi.fn(async () => false),
    unlink: vi.fn(async () => { device.paired = false; }),
    forget: vi.fn(() => { device.paired = false; }),
    token: () => 'token',
    readRendererState: () => ({ paired: device.paired }),
  };
  const app = { team, origin: saved, refused: false, time: 0 };
  const setTeam = vi.fn((t) => { app.team = t; });
  const reconnect = vi.fn();
  const link = plannerLink({
    auth: () => device, origin: saved, saveOrigin: (o) => { app.origin = o; }, getTeam: () => app.team, setTeam,
    linkFailed: () => app.refused, reconnect, sleep: async (ms) => { app.time += ms; }, now: () => app.time,
  });
  return { app, device, link, setTeam, reconnect };
}

describe('pickTeam', () => {
  it('running start first, then the current team, then any, else none', () => {
    expect(pickTeam({ start: { ...B, slotId: 's' }, teams: [A, B], current: A })).toEqual(B);
    expect(pickTeam({ start: null, teams: [A, B], current: B })).toEqual(B);
    expect(pickTeam({ start: null, teams: [A], current: B })).toEqual(A);
    expect(pickTeam({ start: null, teams: [], current: B })).toBeNull();
  });
});

describe('planner link', () => {
  it('takes the team from the planner and keeps to its changes', async () => {
    const { app, device, link, setTeam } = setup();
    await link.sync(true);
    expect(app.team).toEqual({ ...A, origin });
    link.select('b');
    expect(app.team).toEqual({ ...B, origin });
    await link.sync(true);
    expect(setTeam).toHaveBeenCalledTimes(2); // nothing changed, no new connection
    device.teams.mockResolvedValue([A, { ...B, teamName: 'Renamed' }]);
    await link.sync(true);
    expect(app.team.teamName).toBe('Renamed');
    device.teams.mockResolvedValue([A]);
    await link.sync(true);
    expect(app.team.teamId).toBe('a'); // removed from B
    device.teams.mockResolvedValue([]);
    await link.sync(true);
    expect(app.team).toBeNull();
  });

  it('follows the start its user is entered for and refuses another team until its end', async () => {
    const { app, device, link } = setup();
    await link.sync(true);
    device.live.mockResolvedValue({ ...B, slotId: 's' });
    await link.sync();
    expect(app.team.teamId).toBe('b');
    link.select('a');
    expect(app.team.teamId).toBe('b');
    expect(link.state().startTeamId).toBe('b');
    device.live.mockResolvedValue({});
    await link.sync();
    expect(app.team.teamId).toBe('b');
    link.select('a');
    expect(app.team.teamId).toBe('a');
  });

  it('keeps the team while the planner is unreachable, drops it when this PC was removed there', async () => {
    const { app, device, link } = setup();
    await link.sync(true);
    device.live.mockRejectedValue(Error('offline'));
    await link.sync();
    expect(app.team.teamId).toBe('a');
    expect(link.state().error).toBe('unreachable');
    device.live.mockRejectedValue(status(401));
    await link.sync();
    expect(app.team).toBeNull();
    expect(link.state()).toMatchObject({ paired: false, teams: null, error: 'revoked' });
  });

  it('tries a refused live connection again while still a member', async () => {
    const { app, link, reconnect } = setup();
    await link.sync(true);
    app.refused = true;
    await link.sync();
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('connects with one approval in the browser', async () => {
    const { app, device, link } = setup({ paired: false, saved: null });
    device.finishPair.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(false)
      .mockImplementationOnce(async () => (device.paired = true));
    await link.connect('planner.example.org');
    expect(app.origin).toBe(origin);
    expect(device.beginPair).toHaveBeenCalledTimes(1);
    expect(app.team).toEqual({ ...A, origin });
    expect(link.state()).toMatchObject({ paired: true, waiting: false, error: null });
  });

  it('a wrong address, no approval and cancelling end the attempt', async () => {
    const { app, device, link } = setup({ paired: false });
    await link.connect('http://planner.example.org');
    expect(link.state()).toMatchObject({ origin, waiting: false, error: 'address' });
    expect(device.beginPair).not.toHaveBeenCalled();
    await link.connect(origin);
    expect(link.state()).toMatchObject({ waiting: false, error: 'expired' });
    device.finishPair.mockImplementation(async () => { link.cancel(); return false; });
    await link.connect(origin);
    expect(link.state()).toMatchObject({ waiting: false, error: null });
    expect(app.team).toBeNull();
  });

  it('another address leaves the old team; disconnecting works without the planner', async () => {
    const { app, device, link } = setup();
    await link.sync(true);
    device.paired = false;
    await link.setOrigin('https://other.example.org');
    expect(app.team).toBeNull();
    device.paired = true;
    await link.sync(true);
    expect(app.team.origin).toBe('https://other.example.org');
    device.unlink.mockRejectedValue(Error('offline'));
    await link.disconnect();
    expect(app.team).toBeNull();
    expect(link.state()).toMatchObject({ paired: false, error: 'left' });
  });

  it('an answer from before disconnecting changes nothing', async () => {
    const { app, device, link } = setup();
    let answer;
    device.live.mockImplementation(() => new Promise((r) => { answer = r; }));
    const slow = link.sync(true);
    await link.disconnect();
    answer({ ...B, slotId: 's' });
    await slow;
    expect(app.team).toBeNull();
  });

  it('a saved team without a pairing is no team', () => {
    expect(setup({ paired: false, team: { ...A, origin } }).app.team).toBeNull();
    expect(setup({ team: { ...A, origin: 'https://other.example.org' } }).app.team).toBeNull();
    expect(setup({ team: { ...A, origin } }).app.team).toEqual({ ...A, origin });
  });
});
