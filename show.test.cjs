// Run with node show.test.cjs. Uses a temporary Chrome profile and simulated Kick chat.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { execFileSync } = require('node:child_process');
const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'wheel-test-'));
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const file = path.join(tmp, 'test.html');
async function scenario() {
    const check = (ok, label) => { if (!ok) throw Error(label); };
    let id = 0;
    const chat = (username, content) => handleKickMessage({ id: ++id, sender: { username }, content });
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const draw = async () => {
        show.deadline = 0;
        tickShow();
        for (let i = 0; i < 30 && drawing; i++) await wait(100);
        check(show?.phase === 'claim', 'claim phase ' + show?.phase + ' ' + wheels.map(w=>w.isSpinning) + byId('show-result').textContent);
    };
    check(modeSelect.value === 'giveaway' && !byId('show-settings').hidden, 'first visit defaults to giveaway');
    setupWheels(2);
    updateConnectionStatus('connected', 'Test');
    byId('show-start').click();
    check(show?.phase === 'entry', 'start');
    chat('a', '!giveaway');
    chat('A', '!giveaway');
    chat('b', '!giveaway');
    chat('c', '!giveaway');
    chat('d', '!slotcall foo');
    check(queue.length === 3, 'entry filters');
    await draw();
    const [first, second] = show.pending;
    check(first.username !== second.username, 'unique');
    chat('d', '!claim');
    chat('d', '!giveaway');
    check(queue.length === 1 && show.pending.length === 2, 'outsider');
    chat(first.username.toUpperCase(), '!CLAIM');
    check(show.claimed.length === 1, 'partial claim');
    const replacement = queue[0].username;
    await draw();
    check(show.pending.length === 1 && show.pending[0].username === replacement, 'replacement');
    chat(replacement, '!claim');
    check(!show && history.length === 2 && !acceptEntries, 'finish');
    dismissWinnerModal();
    byId('show-start').click();
    chat('e', '!giveaway');
    await draw();
    show.deadline = 0;
    chat('e', '!claim');
    check(!show && history.length === 2, 'late claim and exhaustion');
    byId('show-start').click();
    updateConnectionStatus('disconnected');
    check(!show && !acceptEntries, 'disconnect');
    updateConnectionStatus('connected', 'Test');
    byId('show-start').click();
    show.deadline = 0;
    tickShow();
    check(!show && !acceptEntries, 'empty countdown');
    extraMode.value = 'required';
    extraUnique.value = 'fold';
    extraUnique.dispatchEvent(new Event('change'));
    extraLabel.value = 'Public address';
    extraMode.dispatchEvent(new Event('input'));
    byId('show-start').click();
    check(byId('show-title').textContent.includes('<Public address>'), 'custom field prompt');
    chat('test', '!giveaway');
    chat('test', '!giveawayX bad');
    check(!queue.length, 'required field and keyword boundary');
    chat('test', '!giveaway First');
    chat('TEST', '!GIVEAWAY   AbC123 Tag');
    chat('other', '!giveaway abc123 TAG');
    check(queue.length === 1 && extraFeedback.textContent.includes('rejected'), 'case-insensitive duplicate');
    check(queue.length === 1 && queue[0].entryText === 'AbC123 Tag', 'correction preserves case');
    check(!chatLogs.at(-1).content.includes('AbC123'), 'redacted log');
    await draw();
    chat('test', '!claim');
    check(history[0].entryText === 'AbC123 Tag' &&
        document.querySelector('#winners-container .entry-detail input').value === 'AbC123 Tag', 'claimed details');
    dismissWinnerModal();
    extraMode.value = 'optional';
    extraMode.dispatchEvent(new Event('input'));
    setEntries(true);
    chat('optional', '!giveaway');
    check(queue.length === 1 && !queue[0].entryText, 'optional bare entry');
    chat('optional', '!giveaway SomeName');
    check(queue[0].entryText === 'SomeName', 'manual giveaway details');
    chat('second', '!giveaway First');
    chat('second', '!giveaway SOMENAME');
    check(queue.length === 2 && queue[1].entryText === 'First', 'duplicate correction keeps old value');
    chat('optional', '!giveaway NewName');
    chat('second', '!giveaway SomeName');
    check(queue[1].entryText === 'SomeName', 'released value reusable');
    extraUnique.value = 'exact';
    extraUnique.dispatchEvent(new Event('change'));
    chat('third', '!giveaway   SomeName ');
    check(queue.length === 2, 'trimmed exact duplicate');
    chat('third', '!giveaway someName');
    check(queue.length === 3, 'case-sensitive values remain distinct');
    extraUnique.value = 'off';
    extraUnique.dispatchEvent(new Event('change'));
    chat('fourth', '!giveaway SomeName');
    check(queue.length === 4, 'duplicates allowed when disabled');
    removeFromQueue(3);
    removeFromQueue(2);
    removeFromQueue(1);
    removeFromQueue(0);
    isBlockchainRngEnabled = true;
    window.fetch = async () => { throw Error('RPC offline'); };
    byId('show-start').click();
    chat('f', '!giveaway');
    show.deadline = 0;
    tickShow();
    await wait(1000);
    check(!show && history.length === 3 && queue.length === 1, 'blockchain failure');
    const tickets = [1, 2, 5, 1].map((weight, i) => ({username: String(i), weight, isGoldSpin: i === 3}));
    const proof = {seeds: [], goldSeeds: [], blockHash: 'hash', queueCommitHash: 'queue'};
    sha256Hex = async input => (input.endsWith(':gold') ? '8' : 'f').repeat(64);
    const plans = await planDraws(tickets, 5, proof);
    check(plans.length === 3 && new Set(plans.map(p => p.winner.username)).size === 3, 'gold uniqueness');
    check(plans[0].winner.winOddsPercent === '66.7' && proof.goldSeeds.length === 3, 'gold weight and seed');
    document.title = 'PASS';
}
const html = read('index.html').replace(/<link[^>]*>|<script src="https:[^>]*><\/script>/g, '')
    .replace('<head>', `<head><script>
    window.alert = msg => document.title = 'FAIL ' + msg;
    window.onerror = msg => document.title = 'FAIL ' + msg;
    window.fetch = async () => ({ok:true, text:async () => ''});
    localStorage.setItem('kick_wheel_landing_seen', 'true');
    </script>`)
    .replace('<script src="script.js"></script>', () => `<script>
    const originalSpin = Wheel.prototype.spin;
    Wheel.prototype.spin = function(done, index, duration) {
        originalSpin.call(this, done, index, duration);
        this.draw();
        this.spinStartTime = performance.now() - duration - 1;
        this.draw();
    };
    ${read('script.js').replace('    animate();', () => '(' + scenario + ')().catch(e => document.title = "FAIL " + e.stack);')}
    </script>`)
    .replace(/<script src="(\w+\.js)"><\/script>/g, (_, name) => '<script>' + read(name) + '</script>');
fs.writeFileSync(file, html);
try {
    const dom = execFileSync(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        ['--headless', '--disable-background-networking', '--user-data-dir=' + path.join(tmp, 'profile'),
         '--virtual-time-budget=15000', '--dump-dom', pathToFileURL(file).href],
        { encoding: 'utf8', timeout: 30000, maxBuffer: 5000000, stdio: ['ignore','pipe','ignore'] });
    const title = dom.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    if (title !== 'PASS') throw Error(title);
    console.log('PASS');
} finally {
    fs.rmSync(tmp, {recursive: true, force: true, maxRetries: 3});
}
