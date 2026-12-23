using System.Globalization;
using System.Speech.Recognition;
using System.Windows.Threading;

namespace Astral.Desktop;

// Parse only the closed English vocabulary. A bare wake consumes no action.
// A follow-up consumes its one chance, even if it is rejected or ambiguous.
internal sealed class WakeGate
{
    internal const int WindowMs = 7000;
    internal static readonly string[] Phrases = [.. VoiceSession.Commands, "cancel", "stop listening"];
    private long deadline;
    internal bool Armed(long now) => now < deadline;
    internal void Reset() => deadline = 0;

    internal (string Status, string? Phrase) Accept(string text, float confidence, long now)
    {
        bool armed = Armed(now);
        Reset();
        bool bare = text.Equals("Astral", StringComparison.OrdinalIgnoreCase);
        bool prefixed = text.StartsWith("Astral ", StringComparison.OrdinalIgnoreCase);
        if (!bare && !prefixed && !armed) return ("ignore", null);
        if (!(confidence >= (bare || prefixed ? 0.78f : 0.68f)))
            return (armed ? "retry" : "ignore", null);
        if (bare)
        {
            deadline = now + WindowMs;
            return ("awake", null);
        }
        var input = prefixed ? text[7..] : text;
        var phrase = Phrases.FirstOrDefault(p => string.Equals(p, input, StringComparison.OrdinalIgnoreCase));
        return phrase switch
        {
            null => (armed ? "retry" : "ignore", null),
            "stop listening" => ("off", null),
            "cancel" => ("waiting", null),
            _ => ("command", phrase)
        };
    }
}

internal sealed class WakeListener : IDisposable
{
    private readonly Dispatcher dispatcher;
    private readonly Action<string, string?> notify;
    private readonly DispatcherTimer timeout = new() { Interval = TimeSpan.FromMilliseconds(WakeGate.WindowMs) };
    private readonly WakeGate gate = new();
    private SpeechRecognitionEngine? engine;
    private Grammar? followUp;
    private long lastLevel;
    private readonly Action<int> level;

    internal WakeListener(Dispatcher dispatcher, Action<string, string?> notify, Action<int> level)
    {
        this.dispatcher = dispatcher;
        this.notify = notify;
        this.level = level;
        timeout.Tick += (_, _) => Disarm("timeout");
    }

    internal static Grammar GrammarFor(CultureInfo culture, bool followUp)
    {
        var choices = new Choices();
        void Add(string text)
        {
            var phrase = new GrammarBuilder { Culture = culture };
            phrase.Append(text);
            choices.Add(phrase);
        }
        if (!followUp) Add("Astral");
        foreach (var command in WakeGate.Phrases) Add(followUp ? command : "Astral " + command);
        var group = new GrammarBuilder { Culture = culture };
        group.Append(choices);
        return new Grammar(group) { Enabled = !followUp };
    }

    internal bool Start()
    {
        Dispose();
        try
        {
            var installed = VoiceSession.EnglishRecognizer();
            if (installed == null) return false;
            engine = new SpeechRecognitionEngine(installed);
            engine.LoadGrammar(GrammarFor(installed.Culture, false));
            followUp = GrammarFor(installed.Culture, true);
            engine.LoadGrammar(followUp);
            engine.RecognizerUpdateReached += UpdateGrammar;
            engine.SpeechRecognized += Recognized;
            engine.SpeechRecognitionRejected += Rejected;
            engine.RecognizeCompleted += Finished;
            engine.AudioLevelUpdated += LevelChanged;
            engine.SetInputToDefaultAudioDevice();
            engine.RecognizeAsync(RecognizeMode.Multiple);
            return true;
        }
        catch (Exception) { Dispose(); return false; }
    }

    // Only the prefixed grammar is live in standby. Synchronize grammar changes
    // with the recognizer. The deadline check also applies to queued callbacks.
    private void UpdateGrammar(object? sender, RecognizerUpdateReachedEventArgs e)
    {
        if (sender != engine || followUp is not { } grammar || e.UserToken is not bool enabled) return;
        try { grammar.Enabled = enabled; }
        catch (InvalidOperationException) { Fail(sender); }
    }

    private void EnableFollowUp(bool enabled)
    {
        try { engine?.RequestRecognizerUpdate(enabled); }
        catch (InvalidOperationException) { Fail(engine); }
    }

    internal void Disarm(string status = "waiting")
    {
        if (engine == null) return;
        timeout.Stop();
        gate.Reset();
        EnableFollowUp(false);
        notify(status, null);
    }

    private void Recognized(object? sender, SpeechRecognizedEventArgs e)
    {
        var text = e.Result.Text;
        var confidence = e.Result.Confidence;
        dispatcher.InvokeAsync(() =>
        {
            if (engine == null || sender != engine) return;
            var (status, phrase) = gate.Accept(text, confidence, Environment.TickCount64);
            if (status == "ignore") return;
            timeout.Stop();
            EnableFollowUp(status == "awake");
            if (status == "awake") timeout.Start();
            notify(status, phrase);
        });
    }

    private void Rejected(object? sender, SpeechRecognitionRejectedEventArgs e)
    {
        dispatcher.InvokeAsync(() =>
        {
            if (sender == engine && timeout.IsEnabled) Disarm("retry");
        });
    }

    private void LevelChanged(object? sender, AudioLevelUpdatedEventArgs e)
    {
        // No steady-state meter events to WebView while waiting for the wake word.
        if (followUp?.Enabled != true) return;
        var now = Environment.TickCount64;
        if (now - Interlocked.Read(ref lastLevel) < 70) return;
        Interlocked.Exchange(ref lastLevel, now);
        var sample = e.AudioLevel;
        dispatcher.InvokeAsync(() =>
        {
            if (engine != null && sender == engine && gate.Armed(Environment.TickCount64)) level(sample);
        });
    }

    private void Finished(object? sender, RecognizeCompletedEventArgs e) => Fail(sender);
    private void Fail(object? sender)
    {
        dispatcher.InvokeAsync(() =>
        {
            if (engine != null && sender == engine) notify("unavailable", null);
        });
    }

    public void Dispose()
    {
        timeout.Stop();
        gate.Reset();
        var active = engine;
        engine = null;
        followUp = null;
        if (active == null) return;
        active.RecognizerUpdateReached -= UpdateGrammar;
        active.SpeechRecognized -= Recognized;
        active.SpeechRecognitionRejected -= Rejected;
        active.RecognizeCompleted -= Finished;
        active.AudioLevelUpdated -= LevelChanged;
        try { active.RecognizeAsyncCancel(); }
        catch (InvalidOperationException) { /* Stopped by the audio provider. */ }
        finally { active.Dispose(); }
    }
}
