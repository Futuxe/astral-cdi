using System.Speech.Recognition;
using System.Windows.Threading;

namespace Astral.Desktop;

// One short, user-initiated utterance. This is never a background listener.
internal sealed class VoiceSession : IDisposable
{
    internal static readonly string[] Commands =
    [
        "search plans", "open assistant", "what is next", "show my tasks", "how much time is left",
        "what is due", "what is on my calendar", "what do i have tomorrow", "how am i doing today",
        "how did i do this week", "how is my computer",
        "full screen", "exit full screen", "open calendar", "world clocks", "focus sounds", "stop sound", "open reminders", "open apps", "mini timer", "give me a briefing", "open focus view", "focus history", "focus rounds",
        "show status", "what time is it", "what day is it", "open projects",
        "open activity", "open settings", "open plan", "open reader",
        "switch to focus", "switch to studio", "switch to rest", "switch to notes",
        "use tiled layout", "use floating layout", "start timer", "pause timer",
        "resume timer", "reset timer", "start a five minute timer",
        "start a twenty five minute timer", "start a fifty minute timer"
    ];

    private readonly Dispatcher dispatcher;
    private readonly Action<object> send;
    private readonly DispatcherTimer timeout = new() { Interval = TimeSpan.FromSeconds(9) };
    private SpeechRecognitionEngine? engine;
    private int request;
    private long lastLevel;

    internal VoiceSession(Dispatcher dispatcher, Action<object> send)
    {
        this.dispatcher = dispatcher;
        this.send = send;
        timeout.Tick += (_, _) => End("timeout");
    }

    internal static Grammar CommandGrammar(System.Globalization.CultureInfo culture)
    {
        var choices = new Choices();
        foreach (var phrase in Commands)
        {
            var command = new GrammarBuilder { Culture = culture };
            command.Append("Astral " + phrase);
            choices.Add(command);
        }
        var grammar = new GrammarBuilder { Culture = culture };
        grammar.Append(choices);
        return new Grammar(grammar);
    }

    internal static RecognizerInfo? EnglishRecognizer() =>
        SpeechRecognitionEngine.InstalledRecognizers()
            .Where(r => r.Culture.TwoLetterISOLanguageName == "en")
            .OrderByDescending(r => r.Culture.Name == "en-US")
            .FirstOrDefault();

    internal void Start(int id)
    {
        if (engine != null) End("cancelled");
        request = id;
        try
        {
            var installed = EnglishRecognizer();
            if (installed == null) { End("unavailable"); return; }

            engine = new SpeechRecognitionEngine(installed);
            engine.LoadGrammar(CommandGrammar(installed.Culture));
            engine.InitialSilenceTimeout = TimeSpan.FromSeconds(5);
            engine.BabbleTimeout = TimeSpan.FromSeconds(5);
            engine.RecognizeCompleted += Completed;
            engine.AudioLevelUpdated += LevelChanged;
            engine.SetInputToDefaultAudioDevice();
            engine.RecognizeAsync(RecognizeMode.Single);
            timeout.Start();
            send(new { type = "voice", id, status = "listening" });
        }
        catch (Exception) { End("unavailable"); }
    }

    private void LevelChanged(object? sender, AudioLevelUpdatedEventArgs e)
    {
        var now = Environment.TickCount64;
        if (now - Interlocked.Read(ref lastLevel) < 70) return;
        Interlocked.Exchange(ref lastLevel, now);
        var level = e.AudioLevel;
        dispatcher.InvokeAsync(() =>
        {
            if (sender == engine && engine != null)
                send(new { type = "voice", id = request, status = "level", level });
        });
    }

    private void Completed(object? sender, RecognizeCompletedEventArgs e)
    {
        dispatcher.InvokeAsync(() =>
        {
            if (engine == null || sender != engine) return;
            if (e.Cancelled || e.Error != null) { End("unavailable"); return; }
            var result = e.Result;
            if (result == null || !(result.Confidence >= 0.65f)) { End("unrecognized"); return; }
            var phrase = Commands.FirstOrDefault(s =>
                string.Equals("Astral " + s, result.Text, StringComparison.OrdinalIgnoreCase));
            End(phrase == null ? "unrecognized" : "review", phrase);
        });
    }

    internal void Cancel(int id)
    {
        if (engine != null && id == request) End("cancelled");
    }

    internal void CancelActive()
    {
        if (engine != null) End("cancelled");
    }

    private void End(string status, string? phrase = null)
    {
        var id = request;
        Dispose();
        send(new { type = "voice", id, status, phrase });
    }

    public void Dispose()
    {
        timeout.Stop();
        var active = engine;
        engine = null;
        if (active == null) return;
        active.RecognizeCompleted -= Completed;
        active.AudioLevelUpdated -= LevelChanged;
        try { active.RecognizeAsyncCancel(); }
        catch (InvalidOperationException) { /* Already complete. */ }
        finally { active.Dispose(); }
    }
}
