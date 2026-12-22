using Astral.Desktop;
using System.Windows;
using Microsoft.Web.WebView2.Wpf;

// Run in an isolated test output directory, never in the installed app profile.
internal static class Program
{
    [STAThread]
    public static int Main()
    {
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
                      click('#search');
                      $('#launcher-query').value = 'task Ship a demo';
                      $('#launcher-query').dispatchEvent(new Event('input'));
                      click('#launcher-results button');
                      check($('#planner').open && $('#task-input').value === 'Ship a demo', 'task draft');
                      $('#plan-note').value = 'Studio cue';
                      click('#save-plan');
                      check($('#next-action').textContent === 'Ship a demo', 'save task');
                      click('#finish-next');
                      check($('#plan-stats').textContent === '1 of 1 done', 'task completion');
                      click('[data-space="Focus"]');
                      check($('#plan-stats').textContent === 'No tasks yet', 'workspace privacy');
                      click('[data-space="Studio"]');
                      check(document.documentElement.dataset.layout === 'floating', 'layout');
                      check($('#plan-preview').textContent === 'Studio cue', 'note');
                      click('#tab-log');
                      check(!$('#log-card').hidden && $('#recent-list').children.length === 3, 'log');
                      click('#settings');
                      $('#theme').value = 'sakura';
                      $('#theme').dispatchEvent(new Event('change', {bubbles: true}));
                      check(document.documentElement.dataset.theme === 'sakura', 'theme');
                      click('#preferences [data-close]');
                      click('#quiet-enter');
                      check(!$('#quiet-controls').hidden && getComputedStyle($('header')).display === 'none', 'focus mode');
                      click('#quiet-exit');
                      click('#focus-history');
                      check($('#week').children.length === 7, 'week');
                      $('#custom-minutes').value = '17';
                      click('#custom-start');
                      check($('#remaining').textContent === '17:00', 'custom timer');
                      click('#run-timer');
                      return 'passed';
                    } catch (e) { return e.message; }
                  })()
                  """);
                if (result != "\"passed\"") throw new Exception("WebView2 interaction failed " + result);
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
                        const watch = ['#talk','#next-action','#date','#remaining','.timer-body','#focus-history'];
                        const clipped = watch.filter(s => {
                          const el = document.querySelector(s);
                          return el.scrollWidth > el.clientWidth + 2;
                        });
                        return {width: innerWidth, height: innerHeight, extraHeight,
                          overflow, overlap, clipped, ok: overflow <= 1 && extraHeight <= 1 && !overlap && !clipped.length};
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
