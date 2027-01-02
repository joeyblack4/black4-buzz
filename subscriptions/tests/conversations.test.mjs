import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { apply } from '../bundles/claude-subscription/plugin.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const flush = () => new Promise(resolve => setImmediate(resolve));
const history = JSON.stringify({ note: 'Context', messages: [1, 2, 3, 4, 5].map(id => ({ id })) });

function fixture({ signedIn = true, accounts, resolveDirectory = async path => path } = {}) {
 let type, dispose;
 const launches = [];
 const probes = [], calls = [];
 const scopes = [];
 const cursors = [];
 const context = 'Current request\n<buzz-event>\nExample\n</buzz-event>';
 apply({
  react: React,
  effect: setup => { dispose = setup(); },
  agents: {
   register: value => { type = value; },
   harness: {
    conversation: async (delivery, scope) => {
     scopes.push(scope);
     return { key: scope === 'channel' ? 'room' : `room/${delivery.thread}` };
    },
    turnPrompt: async (_delivery, _conversation, { cursor }) => {
     cursors.push(cursor);
     return { text: `<thread-context>\n${history}\n</thread-context>\n\n${context}`,
      cursor: `cursor-${cursors.length}`, restore() {} };
    },
    systemPrompt: async () => 'Instructions',
    tools: () => async () => ({}),
    reply: async () => {},
   },
  },
  host: {
   resolveDirectory,
   serveMcp: async () => ({ url: 'http://localhost/mcp', headers: [], close: async () => {} }),
   spawn: async (_id, { args, cwd, onStdout, env }) => {
    const profile = env.CLAUDE_CONFIG_DIR?.split('/').at(-1) || 'default';
    calls.push({ args, env, profile });
    if (args[0] === 'auth') {
     probes.push('auth');
     if (args[1] === 'login') accounts[profile] = 'claude-test-' + profile;
     return {
      end: async () => onStdout(JSON.stringify({ loggedIn: accounts ? !!accounts[profile] : signedIn, authMethod: 'claude.ai', email: profile+'@example.test' })),
      exited: Promise.resolve(accounts && !accounts[profile] ? 1 : 0), kill: async () => {},
     };
    }
    if (args.includes('stream-json')) {
     probes.push('models');
     let finish;
     const exited = new Promise(resolve => { finish = resolve; });
     return {
      write: async line => {
       const req = JSON.parse(line);
       onStdout(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: req.request_id, response: { models: accounts ? [{ value: 'opus', resolvedModel: accounts[profile], supportedEffortLevels: ['high'] }] : [{ value: 'sonnet', resolvedModel: 'claude-sonnet-5', displayName: 'Sonnet' }, { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportsEffort: true, supportedEffortLevels: ['low', 'medium', 'high'] }] } } }) + '\n');
      },
      end: async () => finish(0), kill: async () => finish(0), exited,
     };
    }
    let finish;
    const exited = new Promise(resolve => { finish = resolve; });
    const launch = {
     args, cwd, profile,
     finish() { onStdout(JSON.stringify({ session_id: `session-${launches.indexOf(launch)}` })); finish(0); },
    };
    launches.push(launch);
    return { end: async prompt => { launch.prompt = prompt; }, kill: async () => finish(1), exited };
   },
  },
 });
 const start = (thread, config = {}, options = {}) => type.run({
  agent: { key: 'neon' }, thread, config, current: () => true,
  signal: new AbortController().signal, ...options,
 });
 return { type, start, launches, probes, calls, signIn: () => { signedIn = true; }, scopes, cursors, context, dispose };
}

test('the Claude mention picker works before opening settings and runs the chosen model', async t => {
 const h = fixture();
 t.after(h.dispose);
 const config = { model: 'claude-opus-5-5', effort: 'high' };
 const [first, second] = await Promise.all([h.type.models({config}), h.type.models({config})]);
 assert.deepEqual(first.models.map(m => m.id), ['claude-sonnet-5', 'claude-opus-5-5']);
 assert.equal(first.current, config.model);
 assert.deepEqual(second, first);
 assert.deepEqual(await h.type.models({config}), first);
 assert.deepEqual(h.probes, ['auth', 'models']);
 assert.equal(h.launches.length, 0);
 const turn = h.start('a', config, { model: first.models[0].id });
 await flush();
 const [launch] = h.launches;
 assert.equal(launch.args[launch.args.indexOf('--model') + 1], 'claude-sonnet-5');
 assert.ok(!launch.args.includes('--effort'));
 launch.finish();
 await turn;
 const next = h.start('a', config);
 await flush();
 const args = h.launches[1].args;
 assert.equal(args[args.indexOf('--model') + 1], 'claude-opus-5-5');
 assert.equal(args[args.indexOf('--effort') + 1], 'high');
 h.launches[1].finish();
 await next;
});

test('a signed-out Claude picker retries after sign-in without launching a turn', async t => {
 const h = fixture({ signedIn: false });
 t.after(h.dispose);
 await assert.rejects(async () => h.type.models({config:{}}), /sign in/i);
 h.signIn();
 assert.equal((await h.type.models({config:{}})).models.length, 2);
 assert.deepEqual(h.probes, ['auth', 'auth', 'models']);
 assert.equal(h.launches.length, 0);
});

test('Identity saves the selected Claude model with the other settings intact', async t => {
 const h = fixture();
 t.after(h.dispose);
 const saves = [];
 const agent = { key: 'test', config: { model: 'claude-opus-5-5', effort: 'high', parallelWork: 6 } };
 let screen;
 await act(async () => {
  screen = create(React.createElement(h.type.tabs[0].component, {
   agent, settingsSection: 'identity', save: async config => saves.push(config),
  }));
 });
 const picker = screen.root.findAllByProps({ label: 'Model' }).find(n => n.props.options);
 assert.equal(picker.props.value, agent.config.model);
 await act(async () => picker.props.onChange('claude-sonnet-5'));
 await act(async () => screen.root.findByType('form').props.onSubmit({ preventDefault() {} }));
 assert.deepEqual(saves, [{ model: 'claude-sonnet-5', effort: '', parallelWork: 6 }]);
 await act(async () => screen.unmount());
});

test('Buzz delivers mentions one at a time while six different threads can work', async t => {
 const h = fixture();
 t.after(h.dispose);
 const held = [];
 const settings = { parallelWork: 6, scope: 'thread' };
 // Buzz delivers the next mention only when run returns. It separately tracks
 // the work passed to workingUntil, including work queued for a busy thread.
 const deliver = async () => {
  for (const thread of ['a', 'a', 'b', 'c', 'd', 'e', 'f', 'g']) {
   await h.start(thread, settings, {
    trigger: { type: 'mention' }, workingUntil: done => held.push(done),
   });
  }
 };
 const delivered = deliver();
 await flush();
 assert.equal(h.launches.length, 6);
 await delivered;
 assert.equal(held.length, 8);
 assert.equal(h.launches.filter(l => l.args.includes('--resume')).length, 0);
 h.launches[1].finish();
 await held[2];
 await flush();
 assert.equal(h.launches.length, 7);
 assert.ok(!h.launches[6].args.includes('--resume'));
 h.launches[0].finish();
 await held[0];
 await flush();
 assert.equal(h.launches.length, 8);
 assert.ok(h.launches[7].args.includes('session-0'));
 for (const launch of h.launches.slice(2)) launch.finish();
 await Promise.all(held);
});

test('Buzz tracks failure and Stop after the mention has returned', async t => {
 const h = fixture();
 t.after(h.dispose);
 t.mock.timers.enable({ apis: ['setTimeout'] });
 const held = [];
 let stop;
 const mention = { trigger: { type: 'mention' }, workingUntil: done => held.push(done) };
 await h.start('slow', { maxTurnMinutes: 5 }, mention);
 await h.start('slow', {}, { ...mention, interruptible: onStop => { stop = onStop; } });
 await flush();
 await stop();
 await held[1];
 const deadline = new AbortController();
 await h.start('slow', {}, { ...mention, signal: deadline.signal });
 const expired = assert.rejects(held[2], /Buzz timed out/);
 deadline.abort(new DOMException('Deadline', 'TimeoutError'));
 await expired;
 const failed = assert.rejects(held[0], /Turn timed out/);
 t.mock.timers.tick(300_000);
 await failed;
 assert.equal(h.launches.length, 1);
});

test('limits parallel work per agent, skips canceled jobs and admits mentions before queued Attention', async t => {
 const h = fixture();
 t.after(h.dispose);
 const oneAtATime = { parallelWork: 1 };
 const started = [];
 const first = h.start('first', oneAtATime);
 const background = h.start('background', oneAtATime, {
  trigger: { type: 'attention' }, acknowledged: () => started.push('attention'),
 });
 const stopped = new AbortController();
 const canceled = h.start('canceled', oneAtATime, { signal: stopped.signal });
 const mention = h.start('mention', oneAtATime, {
  trigger: { type: 'mention' }, acknowledged: () => started.push('mention'),
 });
 const secondAgent = h.start('other', oneAtATime, { agent: { key: 'second' } });
 await flush();
 assert.equal(h.launches.length, 2);
 assert.match(h.launches[1].cwd, /second$/);
 stopped.abort();
 await canceled;
 h.launches[1].finish();
 await secondAgent;
 h.launches[0].finish();
 await first;
 await flush();
 assert.equal(h.launches.length, 3);
 assert.deepEqual(started, ['mention']);
 h.launches[2].finish();
 await mention;
 await flush();
 h.launches[3].finish();
 await background;
 assert.deepEqual(started, ['mention', 'attention']);
 assert.equal(h.launches.length, 4);
});

test('reuses a channel across threads, rotates by completed turns and limits injected context', async t => {
 const h = fixture();
 t.after(h.dispose);
 const settings = { scope: 'channel', freshSessionAfter: 10, contextMessageLimit: 4 };
 const first = h.start('one', settings);
 const second = h.start('two', settings);
 await flush();
 assert.equal(h.launches.length, 1);
 const prompt = h.launches[0].prompt;
 assert.ok(prompt.endsWith(h.context));
 assert.equal(JSON.parse(prompt.split('\n')[1]).messages.length, 4);
 assert.doesNotMatch(prompt, /"id":1/);
 h.launches[0].finish();
 await first;
 await flush();
 assert.ok(h.launches[1].args.includes('--resume'));
 h.launches[1].finish();
 await second;
 for (let index = 2; index <= 10; index++) {
  const turn = h.start('two', { ...settings, contextMessageLimit: 0 });
  await flush();
  assert.equal(h.launches[index].prompt, h.context);
  assert.equal(h.launches[index].args.includes('--resume'), index < 10);
  h.launches[index].finish();
  await turn;
 }
 assert.equal(h.cursors[0], undefined);
 assert.equal(h.cursors[1], 'cursor-1');
 assert.equal(h.cursors[10], undefined);
 assert.ok(h.scopes.every(scope => scope === 'channel'));
});

test('a configured turn limit stops the provider and frees the next conversation', async t => {
 const h = fixture();
 t.after(h.dispose);
 t.mock.timers.enable({ apis: ['setTimeout'] });
 const settings = { maxTurnMinutes: 5, parallelWork: 1 };
 const timed = assert.rejects(h.start('slow', settings), /Turn timed out/);
 const next = h.start('next', settings);
 await flush();
 t.mock.timers.tick(299_999);
 assert.equal(h.launches.length, 1);
 t.mock.timers.tick(1);
 await timed;
 await flush();
 assert.equal(h.launches.length, 2);
 h.launches[1].finish();
 await next;
});

test('runtime settings keep sign-in out of Identity, save choices and reset after a running turn', async t => {
 const h = fixture();
 t.after(h.dispose);
 const [settings] = h.type.tabs;
 const saves = [];
 const agent = { key: 'neon', config: { model: 'opus', effort: 'medium' } };
 const props = { agent, save: async config => saves.push(config) };
 let screen;
 await act(async () => { screen = create(React.createElement(settings.component, { ...props, settingsSection: 'identity' })); });
 assert.equal(screen.root.findAllByProps({ title: 'Sign-in' }).length, 0);
 await act(async () => {
  screen.update(React.createElement(settings.component, { ...props, settingsSection: 'runtime' }));
 });
 assert.ok(screen.root.findAllByProps({ title: 'Sign-in' }).length);
 const cap = screen.root.findAllByProps({ label: 'Parallel work' }).find(node => node.props.options);
 await act(async () => cap.props.onChange('1'));
 await act(async () => screen.root.findByType('form').props.onSubmit({ preventDefault() {} }));
 assert.deepEqual(saves, [{ ...agent.config, parallelWork: 1 }]);
 const running = h.start('one');
 await flush();
 const reset = screen.root.findAllByType('button').find(button =>
  button.findAllByType('span').some(span => span.children.includes('Reset sessions')));
 await act(async () => reset.props.onClick({}));
 h.launches[0].finish();
 await running;
 const after = h.start('one');
 await flush();
 assert.ok(!h.launches[1].args.includes('--resume'));
 h.launches[1].finish();
 await after;
 await act(async () => screen.unmount());
});

test('parallel Claude agents use separate catalogs, account folders, models and effort', async t => {
 const accounts = { default: 'claude-test-1', 2: 'claude-test-2', 3: 'claude-test-3' };
 const h = fixture({ accounts });
 t.after(h.dispose);
 const agents = Object.keys(accounts).map(key => ({
  key, config: key === 'default' ? {} : { claudeAccount: key, effort: 'high' },
 }));
 const menus = await Promise.all(agents.map(agent => h.type.models(agent)));
 for (const [i, agent] of agents.entries()) {
  assert.deepEqual(menus[i].models.map(m => m.id), [accounts[agent.key]]);
 }
 const turns = agents.map(agent => h.start('same', agent.config, {agent}));
 await flush();
 assert.equal(h.launches.length, 3);
 for (const {args, env, profile} of h.calls) {
  assert.equal(env.CLAUDE_CONFIG_DIR, profile === 'default' ? undefined : '~/.buzz/CLAUDE_ACCOUNTS/' + profile);
  assert.equal(env.ANTHROPIC_API_KEY, null);
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, null);
  if (args[0] !== '-p') continue;
  assert.equal(args[args.indexOf('--model') + 1], accounts[profile]);
  if (profile !== 'default') assert.equal(args[args.indexOf('--effort') + 1], 'high');
 }
 h.launches.forEach(launch => launch.finish());
 await Promise.all(turns);
});

test('the same thread stays serial and cannot resume a different Claude account', async t => {
 const h = fixture({ accounts: { default: 'claude-test-1', 2: 'claude-test-2' } });
 t.after(h.dispose);
 const turns = [{}, {claudeAccount:'2'}, {claudeAccount:'2'}, {}].map(config => h.start('one', config));
 for (let i=0; i<4; i++) {
  await flush();
  assert.equal(h.launches.length, i+1);
  assert.equal(h.launches[i].args.includes('--resume'), i===2);
  assert.equal(h.cursors[i], i===2 ? 'cursor-2' : undefined);
  h.launches[i].finish();
 }
 await Promise.all(turns);
});

test('bad slots, missing directories, lost sign-ins and mismatched choices never run on Default', async t => {
 const accounts = { default: 'claude-test-1', 2: 'claude-test-2' };
 const h = fixture({ accounts, resolveDirectory: async path => path.endsWith('/3') ? '' : path });
 t.after(h.dispose);
 await assert.rejects(h.start('a', {claudeAccount:'../default'}), /valid Claude/);
 await assert.rejects(h.start('b', {claudeAccount:'3'}), /Connect Account 3/);
 assert.equal(h.calls.length, 0);
 const config = {claudeAccount:'2'};
 await assert.rejects(h.start('a', config, {model:accounts.default}), /Choose a model/);
 await assert.rejects(h.start('a', config, {effort:'max'}), /thinking/);
 delete accounts[2];
 await assert.rejects(h.start('b', config), /Connect Account 2/);
 assert.equal(h.launches.length, 0);
 assert.ok(h.calls.every(c => c.profile==='2'));
});

test('Identity signs into the selected slot, resets stale choices and saves an exact model', async t => {
 const h = fixture({ accounts:{default:'claude-test-1'} });
 t.after(h.dispose);
 const saved = [];
 const agent = {key:'test',config:{model:'claude-test-1',effort:'high',parallelWork:6}};
 let screen;
 await act(async () => {screen=create(React.createElement(h.type.tabs[0].component,{
  agent,settingsSection:'identity',save:async config=>saved.push(config),
 }));});
 const pick = label => screen.root.findAllByProps({label}).find(n=>n.props.options);
 await act(async () => pick('Claude account').props.onChange('2'));
 assert.equal(pick('Model').props.disabled,true);
 assert.equal(screen.root.findAllByProps({title:'Claude CLI'}).length,0);
 assert.equal(screen.root.findByProps({type:'submit'}).props.disabled,true);
 const sign = screen.root.findAllByType('button').find(n=>n.findAllByType('span').some(s=>s.children.includes('Sign in with Claude')));
 await act(async()=>sign.props.onClick({}));
 assert.deepEqual(h.calls.filter(c=>c.args.includes('login')).map(c=>c.profile),['2']);
 assert.equal(pick('Model').props.value,'claude-test-2');
 await act(async()=>screen.root.findByType('form').props.onSubmit({preventDefault(){}}));
 assert.deepEqual(saved,[{claudeAccount:'2',model:'claude-test-2',effort:'',parallelWork:6}]);
 assert.equal((await h.type.models(agent)).current,'claude-test-1');
 await act(async()=>screen.unmount());
});
