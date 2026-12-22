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
                      return 'passed';
                    } catch (e) { return e.message; }
                  })()
                  """);
                if (result != "\"passed\"") throw new Exception("WebView2 interaction failed " + result);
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
