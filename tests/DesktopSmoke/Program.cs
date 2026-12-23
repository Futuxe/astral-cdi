using Astral.Desktop;
using System.Windows;
using System.IO;
using System.Speech.Recognition;
using Microsoft.Web.WebView2.Wpf;

// Run in an isolated test output directory, never in the installed app profile.
internal static class Program
{
    private static void CheckLocalFeatures()
    {
        foreach (var id in new[] { "calculator", "paint", "notepad" })
        {
            var target = AppChoice.FromId(id)?.StartInfo();
            if (target == null || Path.GetDirectoryName(target.FileName) != Environment.SystemDirectory ||
                target.ArgumentList.Count != 0 || target.Arguments.Length != 0 || target.UseShellExecute)
                throw new Exception("Launcher must target a fixed application without arguments");
        }
        foreach (var invalid in new[] { "notepad.exe", "unknown", "paint /?", "folder/app", "" })
            if (AppChoice.FromId(invalid) != null) throw new Exception("Unexpected app identifier");

        // Synthetic files only, created in this test's own temporary project folder.
        var fixture = Directory.CreateTempSubdirectory("AstralFixture-");
        try
        {
            foreach (var (name, marker) in new[] {
                ("test-site", "index.html"), ("app", "sample.csproj"),
                ("node_modules", "package.json"), ("c-tools", "CMakeLists.txt"),
                ("inner/too-deep", "go.mod") })
            {
                var dir = fixture.CreateSubdirectory(name);
                File.WriteAllText(Path.Combine(dir.FullName, marker), "");
            }
            var scan = ProjectScanner.Scan(fixture.FullName);
            if (!scan.Projects.Select(x => x.Kind).SequenceEqual(new[] { ".NET", "CMake", "Website" }))
                throw new Exception("Unexpected project scanner results");
            try
            {
                ProjectScanner.Scan(fixture.FullName, new CancellationToken(true));
                throw new Exception("Scan did not cancel");
            }
            catch (OperationCanceledException) { }
            Console.WriteLine("Passed local folder limits, filtering and cancellation.");
        }
        finally { fixture.Delete(true); }

        var gate = new WakeGate();
        static void Expect((string Status, string? Phrase) actual, string status, string? phrase = null)
        {
            if (actual != (status, phrase)) throw new Exception($"Wake decision {actual} instead of {status}");
        }
        Expect(gate.Accept("show status", .99f, 100), "ignore");
        Expect(gate.Accept("Astral", .50f, 110), "ignore");
        Expect(gate.Accept("Jarvis show status", .99f, 120), "ignore");
        Expect(gate.Accept("Astral", .96f, 130), "awake");
        Expect(gate.Accept("show status", .96f, 150), "command", "show status");
        Expect(gate.Accept("show status", .96f, 160), "ignore");
        Expect(gate.Accept("Astral", .90f, 200), "awake");
        Expect(gate.Accept("reset timer", .98f, 200 + WakeGate.WindowMs), "ignore");
        Expect(gate.Accept("Astral full screen", .9f, 8200), "command", "full screen");
        Expect(gate.Accept("Astral open notepad", .99f, 8250), "ignore");
        Expect(gate.Accept("Astral", .98f, 8300), "awake");
        Expect(gate.Accept("show status", .1f, 8310), "retry");
        Expect(gate.Accept("show status", .99f, 8330), "ignore");
        Expect(gate.Accept("Astral stop listening", .9f, 8400), "off");
        Console.WriteLine("Passed wake gate, timeout, unrecognized speech and one-command limit.");

        var culture = System.Globalization.CultureInfo.GetCultureInfo("en-US");
        _ = VoiceSession.CommandGrammar(culture);
        _ = WakeListener.GrammarFor(culture, true);
        _ = WakeListener.GrammarFor(culture, false);
        var installed = SpeechRecognitionEngine.InstalledRecognizers()
            .FirstOrDefault(r => r.Culture.TwoLetterISOLanguageName == "en");
        if (installed == null)
        {
            Console.WriteLine("No English recognizer on runner. Grammar constructed, emulation skipped.");
            return;
        }
        using var engine = new SpeechRecognitionEngine(installed);
        engine.LoadGrammar(VoiceSession.CommandGrammar(installed.Culture));
        foreach (var phrase in new[] { "Astral show status", "Astral what is next", "Astral how much time is left" })
        {
            var result = engine.EmulateRecognize(phrase);
            if (!string.Equals(result?.Text, phrase, StringComparison.OrdinalIgnoreCase))
                throw new Exception("Speech grammar emulation failed for " + phrase);
        }
        engine.UnloadAllGrammars();
        var wakeGrammar = WakeListener.GrammarFor(installed.Culture, false);
        var followUp = WakeListener.GrammarFor(installed.Culture, true);
        engine.LoadGrammar(wakeGrammar);
        engine.LoadGrammar(followUp);
        if (engine.EmulateRecognize("show status") != null)
            throw new Exception("Unprefixed command recognized in standby");
        foreach (var phrase in new[] { "Astral", "Astral show status", "Astral stop listening", "Astral full screen" })
        {
            var result = engine.EmulateRecognize(phrase);
            if (!string.Equals(result?.Text, phrase, StringComparison.OrdinalIgnoreCase))
                throw new Exception("Wake grammar emulation failed for " + phrase);
        }
        followUp.Enabled = true;
        if (engine.EmulateRecognize("show status") == null)
            throw new Exception("The post-wake command grammar did not accept a follow-up");
        followUp.Enabled = false;
        if (engine.EmulateRecognize("show status") != null)
            throw new Exception("Follow-up grammar still enabled");
        Console.WriteLine("Passed speech grammar emulation without microphone input.");
    }

    private static async Task WaitFor(WebView2 view, string expression)
    {
        for (int attempt = 0; attempt < 60; attempt++)
        {
            await Task.Delay(100);
            if (await view.ExecuteScriptAsync(expression) == "true") return;
        }
        throw new TimeoutException("Timed out waiting for " + expression);
    }

    [STAThread]
    public static int Main()
    {
        CheckLocalFeatures();
        var app = new Application();
        var window = new MainWindow();
        var profile = System.IO.Directory.CreateTempSubdirectory("AstralTest-");
        ((WebView2)window.FindName("AstralView")).CreationProperties =
            new CoreWebView2CreationProperties { UserDataFolder = profile.FullName };
        int exitCode = 1;
        window.ContentRendered += async (_, _) =>
        {
            try
            {
                var view = (WebView2)window.FindName("AstralView");
                string state = "not loaded";
                for (int attempt = 0; attempt < 120; attempt++)
                {
                    await Task.Delay(250);
                    if (view.CoreWebView2 == null) continue;
                    state = await view.ExecuteScriptAsync("""
                        document.querySelector('#host')?.textContent === 'Windows desktop' &&
                        document.querySelector('#clock')?.textContent !== '--:--' ? 'ready' :
                          document.title + ' / ' + document.querySelector('#host')?.textContent
                        """);
                    if (state == "\"ready\"") break;
                }
                if (state != "\"ready\"") throw new Exception("Dashboard failed to start, last state " + state);
                var result = await view.ExecuteScriptAsync("""
                  (() => {
                    try {
                      const $ = sel => document.querySelector(sel);
                      const click = sel => $(sel).click();
                      const check = (v, msg) => { if (!v) throw new Error(msg); };
                      check(!$('#project-scan').hidden && !$('#voice-mode-row').hidden, 'native features');
                      check(!document.querySelector('dialog[open]'), 'startup dialog');
                      click('#run-timer');
                      check($('#run-timer span').textContent === 'Pause', 'start timer');
                      click('#reset-timer');
                      click('[data-space="Studio"]');
                      click('button[data-layout="floating"]');
                      click('#arrange-open');
                      click('#mirror');
                      click('#clock-below');
                      click('#timer-below');
                      check($('#slot-a').textContent === 'Plan' && $('#slot-d').textContent === 'Clock', 'positions preview');
                      click('#save-positions');
                      check(document.documentElement.dataset.mirror === 'true', 'apply positions');
                      click('#search');
                      $('#launcher-query').value = 'task Ship a demo';
                      $('#launcher-query').dispatchEvent(new Event('input'));
                      click('#launcher-results button');
                      check($('#planner').open && $('#task-input').value === 'Ship a demo', 'task draft');
                      $('#plan-note').value = 'Studio cue';
                      click('#save-plan');
                      check($('#next-action').textContent === 'Ship a demo', 'save task');
                      click('#search');
                      $('#launcher-query').value = 'brief me';
                      $('#launcher-query').dispatchEvent(new Event('input'));
                      click('#launcher-results button');
                      check($('#reader').open && $('#speech-text').value.includes('Ship a demo'), 'briefing');
                      check(!$('#speech-text').value.includes('Studio cue'), 'private notes');
                      click('#reader [data-close]');
                      click('#ask-open');
                      check($('#assistant').open && $('#ask-space').textContent === 'Studio', 'local assistant');
                      click('#ask-prompts button');
                      check($('.ask-reply').textContent.includes('Ship a demo'), 'next answer');
                      check(!$('#ask-thread').textContent.includes('Studio cue'), 'assistant excludes notes');
                      click('.ask-links button:last-child');
                      check($('#reader').open && $('#speech-text').value.includes('Ship a demo'), 'answer into reader');
                      click('#reader [data-close]');
                      click('#ask-open');
                      const question = text => {
                        $('#ask-query').value = text;
                        click('#ask-submit');
                      };
                      question('Time in New York?');
                      question('And in Tokyo?');
                      check($('#ask-thread article:last-child .ask-reply').textContent.includes('Tokyo'), 'follow up');
                      for (let i=0; i<10; i++) question('2+2');
                      check($('#ask-thread').childElementCount === 8, 'bounded chat');
                      click('#ask-clear');
                      check(!$('#ask-thread').childElementCount, 'clear chat');
                      question('Show my tasks');
                      click('#assistant [data-close]');
                      check(!$('#activity-list').textContent.includes('Ship a demo'), 'private log');
                      click('#find-open');
                      check($('#finder').open && $('#find-summary').children.length === 4, 'plan overview');
                      click('.find-remind');
                      check($('#reminders').open && $('#reminder-text').value === 'Ship a demo', 'reminder draft from task');
                      check(!$('#reminder-list').children.length, 'reminder review required');
                      click('#reminders [data-close]');
                      click('#finish-next');
                      check($('#plan-stats').textContent === '1 of 1 done', 'task completion');
                      click('[data-space="Focus"]');
                      check($('#plan-stats').textContent === 'No tasks yet', 'workspace privacy');
                      check(!$('#ask-thread').childElementCount, 'reset chat on workspace switch');
                      check(document.documentElement.dataset.mirror === 'false', 'independent positions');
                      click('#search');
                      $('#launcher-query').value = 'find cue';
                      $('#launcher-query').dispatchEvent(new Event('input'));
                      click('#launcher-results button');
                      check($('#finder').open && $('#find-results').children.length === 1, 'cross-workspace search');
                      click('.find-jump');
                      const note = $('#plan-note');
                      check($('#planner').open && note.value.slice(note.selectionStart, note.selectionEnd) === 'cue', 'jump to note');
                      click('#planner [data-close]');
                      click('#find-open');
                      $('#find-kind').value = 'done';
                      $('#find-kind').dispatchEvent(new Event('change'));
                      check($('#find-results').children.length === 1 && !$('.find-remind'), 'completed filter');
                      click('.find-jump');
                      check(document.activeElement.value === 'Ship a demo', 'jump to task');
                      click('#planner [data-close]');
                      check(document.documentElement.dataset.layout === 'floating', 'layout');
                      check($('#plan-preview').textContent === 'Studio cue', 'note');
                      check(document.documentElement.dataset.clockBelow === 'true', 'saved positions');
                      click('#tab-log');
                      check(!$('#log-card').hidden && $('#recent-list').children.length === 3, 'log');
                      click('#settings');
                      check(!$('#wake-options').hidden && $('#wake-enable').getAttribute('aria-pressed') === 'false', 'wake default off');
                      $('#voice-mode').value = 'levels';
                      $('#voice-mode').dispatchEvent(new Event('change', {bubbles:true}));
                      check($('#wake-options').hidden, 'visualizer has no wake requests');
                      $('#voice-mode').value = 'command';
                      $('#voice-mode').dispatchEvent(new Event('change', {bubbles:true}));
                      check(!$('#wake-options').hidden, 'wake available in command mode');
                      $('#theme').value = 'sakura';
                      $('#theme').dispatchEvent(new Event('change', {bubbles: true}));
                      check(document.documentElement.dataset.theme === 'sakura', 'theme');
                      click('#preferences [data-close]');
                      document.dispatchEvent(new KeyboardEvent('keydown', { key: '?' }));
                      check($('#shortcuts').open, 'shortcuts');
                      click('#shortcuts [data-close]');
                      click('#search');
                      $('#launcher-query').value = 'Remind me in 15 minutes to Verify timer';
                      $('#launcher-query').dispatchEvent(new Event('input'));
                      click('#launcher-results button');
                      check($('#reminders').open && $('#reminder-text').value === 'Verify timer', 'reminder preview');
                      check(!$('#reminder-list').children.length, 'reminder created without review');
                      click('#reminder-save');
                      check($('#reminder-list').children.length === 1, 'save reminder');
                      click('#reminder-list li button:last-child');
                      check(!$('#reminder-list').children.length, 'remove reminder');
                      click('#undo-reminder');
                      check($('#reminder-list').children.length === 1, 'undo reminder');
                      click('#reminders [data-close]');
                      click('#date');
                      check($('#calendar').open && $('#calendar-grid [aria-current=date]'), 'calendar today');
                      const currentMonth = $('#calendar-month').textContent;
                      click('#calendar-next');
                      check($('#calendar-month').textContent !== currentMonth, 'next month');
                      click('#calendar-today');
                      const day = $('#calendar-grid [aria-pressed=true]');
                      day.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
                      check(!$('#calendar-grid [aria-current=date][aria-pressed=true]'), 'day navigation');
                      click('#calendar-create');
                      const tomorrow = new Date();
                      tomorrow.setDate(tomorrow.getDate() + 1);
                      check($('#reminders').open && new Date($('#reminder-time').value).toDateString() === tomorrow.toDateString(), 'calendar draft');
                      check($('#reminder-list').children.length === 1, 'draft requires review');
                      $('#reminder-text').value = 'Test weekly';
                      $('#reminder-repeat').value = 'weekly';
                      click('#reminder-save');
                      check($('#reminder-list').children.length === 2, 'weekly reminder');
                      click('#reminders [data-close]');
                      click('#date');
                      $('#calendar-grid [aria-pressed=true]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
                      check($('#calendar-list').textContent.includes('Test weekly'), 'calendar schedule');
                      click('#calendar-review');
                      click('#undo-reminder');
                      check($('#reminder-list').children.length === 1, 'undo weekly');
                      click('#reminders [data-close]');
                      click('#sound-open');
                      check($('#sound').open && $('#sound-status').textContent === 'Sound off', 'quiet startup');
                      check(!$('#sound-cues').checked, 'unexpected startup chime');
                      $('#sound-scene').value = 'Drift';
                      $('#sound-scene').dispatchEvent(new Event('change'));
                      check($('#sound-status').textContent === 'Sound off', 'selection started audio');
                      click('#sound [data-close]');
                      const ask = text => {
                        if (!$('#launcher').open) click('#search');
                        $('#launcher-query').value = text;
                        $('#launcher-query').dispatchEvent(new Event('input'));
                      };
                      ask('= 1/0');
                      check(!$('#launcher-results button') && $('#launcher-results').textContent.includes('zero'), 'math guidance');
                      ask('= (7 + 3) * 4');
                      check($('#launcher-results button').textContent.includes('40'), 'inline answer');
                      click('#launcher-results button');
                      check($('#answer').open && $('#answer-value').textContent === '40' && $('#answer-pin').hidden, 'math');
                      click('#answer-another');
                      ask('8 GiB to MiB');
                      click('#launcher-results button');
                      click('#answer-read');
                      check($('#reader').open && $('#speech-text').value === '8,192 MiB', 'conversion into reader');
                      click('#reader [data-close]');
                      ask('time in Berlin');
                      click('#launcher-results button');
                      click('#answer-pin');
                      check($('#clocks').open && $('#city-list').textContent.includes('Berlin'), 'pin from answer');
                      click('#city-list li:last-child button');
                      check(!$('#city-list').textContent.includes('Berlin'), 'unpin clock');
                      click('#clocks [data-close]');
                      click('#clock-open');
                      $('#city-input').value = 'Warsaw';
                      $('#city-input').dispatchEvent(new Event('input'));
                      click('#city-choices button');
                      check($('#city-list').textContent.includes('Warsaw'), 'pin clock');
                      click('#clocks [data-close]');
                      click('#quiet-enter');
                      check(!$('#quiet-controls').hidden && getComputedStyle($('header')).display === 'none', 'focus mode');
                      click('#quiet-exit');
                      click('#focus-history');
                      check($('#week').children.length === 7, 'week');
                      $('#goal-minutes').value = '60';
                      click('#goal-save');
                      check(!$('#goal-progress').hidden && $('#goal-progress').max === 60, 'daily goal');
                      click('#round-open');
                      check($('#rounds').open && $('#round-preview').textContent.includes('100 min'), 'rounds preview');
                      click('#round-start');
                      check($('#timer-title').textContent === 'Focus 1/4', 'rounds started');
                      check($('[data-minutes]').disabled && $('#custom-start').disabled, 'protect rounds');
                      click('#run-timer');
                      click('#quiet-enter');
                      check($('#quiet-caption').textContent === 'Focus 1/4', 'rounds in focus view');
                      click('#quiet-exit');
                      click('#reset-timer');
                      check($('#timer-title').textContent === 'Focus timer' && !$('#custom-start').disabled, 'end rounds');
                      click('#focus-history');
                      $('#custom-minutes').value = '17';
                      click('#custom-start');
                      check($('#remaining').textContent === '17:00', 'custom timer');
                      click('#run-timer');
                      return 'passed';
                    } catch (e) { return e.message; }
                  })()
                  """);
                if (result != "\"passed\"") throw new Exception("WebView2 interaction failed " + result);
                var savedWidth = window.ActualWidth;
                var savedHeight = window.ActualHeight;
                await view.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown', {key:'F11'}))");
                const string fillsDisplay = "document.documentElement.dataset.fullscreen === 'on' && Math.abs(innerWidth-screen.width)<=2 && Math.abs(innerHeight-screen.height)<=2";
                await WaitFor(view, fillsDisplay);
                if (window.WindowStyle != WindowStyle.None || window.Topmost)
                    throw new Exception("Fullscreen should be borderless without forcing topmost");
                await view.ExecuteScriptAsync("document.querySelector('#mini-open').click()");
                await WaitFor(view, "document.documentElement.dataset.mini === 'on' && innerWidth < 450");
                await WaitFor(view, "document.querySelector('#core').width <= 360 && document.querySelector('#core').width > 1");
                if (!window.Topmost) throw new Exception("Mini timer was not pinned");
                var mini = await view.ExecuteScriptAsync("""
                  document.querySelector('#quiet-time').textContent === '17:00' &&
                  document.documentElement.scrollWidth <= innerWidth &&
                  document.documentElement.scrollHeight <= innerHeight + 1 &&
                  document.querySelector('#mini-return').getBoundingClientRect().bottom <= innerHeight
                  """);
                if (mini != "true") throw new Exception("Mini timer controls did not fit");
                await view.ExecuteScriptAsync("document.querySelector('#mini-pin').click()");
                await WaitFor(view, "document.querySelector('#mini-pin').getAttribute('aria-pressed') === 'false'");
                if (window.Topmost) throw new Exception("Timer still pinned");
                await view.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))");
                await WaitFor(view, "document.documentElement.dataset.mini === 'off' && innerWidth > 700");
                await WaitFor(view, fillsDisplay);
                await view.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape'}))");
                await WaitFor(view, "document.documentElement.dataset.fullscreen === 'off'");
                await Task.Delay(250);
                if (window.WindowStyle == WindowStyle.None) throw new Exception("Window frame still missing");
                Console.WriteLine("Passed monitor coverage, fullscreen to mini and back, and Escape.");
                if (window.Topmost || Math.Abs(window.ActualWidth - savedWidth) > 2 || Math.Abs(window.ActualHeight - savedHeight) > 2)
                    throw new Exception("Window restore failed");
                Console.WriteLine("Passed mini timer pin, layout, timer continuity and restore smoke checks.");

                var reloaded = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
                view.NavigationCompleted += (_, e) => reloaded.TrySetResult(e.IsSuccess);
                view.Reload();
                if (!await reloaded.Task.WaitAsync(TimeSpan.FromSeconds(15))) throw new Exception("Reload failed");
                await Task.Delay(1500);
                var resumed = await view.ExecuteScriptAsync("""
                  (() => {
                    const $ = sel => document.querySelector(sel);
                    return [$('#plan-preview').textContent, document.documentElement.dataset.theme,
                        $('#remaining').textContent, $('#resources').hidden, $('#ram-value').textContent];
                  })()
                  """);
                Console.WriteLine("Restored plan, theme, timer, Windows metrics " + resumed);
                var reminder = await view.ExecuteScriptAsync("""
                  (() => {
                    if (document.querySelector('#goal-progress').max !== 60) return 'goal lost';
                    document.querySelector('#clock-open').click();
                    const clocks = document.querySelector('#city-list').textContent;
                    if (!clocks.includes('Warsaw') || clocks.includes('Berlin')) return 'clocks lost';
                    document.querySelector('#clocks [data-close]').click();
                    document.querySelector('#reminder-open').click();
                    const item = document.querySelector('#reminder-list strong')?.textContent;
                    document.querySelector('#reminders [data-close]').click();
                    return item;
                  })()
                  """);
                if (reminder != "\"Verify timer\"") throw new Exception("Reminder recovery failed");
                if (!resumed.StartsWith("[\"Studio cue\",\"sakura\",\"17:00\",false,") || !resumed.Contains('%'))
                    throw new Exception("Session recovery or Windows metrics failed");

                foreach (var (w, h) in new[] { (800, 560), (916, 660), (1024, 720), (1280, 820), (1600, 1000) })
                {
                    window.Width = w;
                    window.Height = h;
                    view.ZoomFactor = w >= 1280 ? 1024.0 / w : 1;
                    await Task.Delay(400);
                    var layout = await view.ExecuteScriptAsync("""
                      (() => {
                        const box = s => document.querySelector(s).getBoundingClientRect();
                        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
                        const extraHeight = document.documentElement.scrollHeight - innerHeight;
                        const overlap = box('nav').right > box('.utilities').left + 1 ||
                            box('h1').right > box('nav').left + 1;
                        const reordered = box('.right').left < box('.left').left &&
                            box('.time').top > box('.spaces').top && box('.focus-timer').top > box('.recent').top;
                        const watch = ['#talk','#next-action','#date','#remaining','.timer-body','#focus-history'];
                        const clipped = watch.filter(s => {
                          const el = document.querySelector(s);
                          return el.scrollWidth > el.clientWidth + 2;
                        });
                        return {width: innerWidth, height: innerHeight, extraHeight,
                          overflow, overlap, reordered, clipped, ok: reordered && overflow <= 1 && extraHeight <= 1 && !overlap && !clipped.length};
                      })()
                      """);
                    Console.WriteLine("Layout " + layout);
                    if (!layout.Contains("\"ok\":true")) throw new Exception("Overlapping or clipped dashboard");
                }
                Console.WriteLine("Passed native host startup and dashboard interactions.");
                exitCode = 0;
            }
            catch (Exception ex) { Console.Error.WriteLine(ex); }
            finally { window.Close(); }
        };
        app.Run(window);
        return exitCode;
    }
}
