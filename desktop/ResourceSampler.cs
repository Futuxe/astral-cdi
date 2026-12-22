using System.Runtime.InteropServices;

namespace Astral.Desktop;

// Read aggregate Windows counters only. No process enumeration, files or elevation.
internal sealed class ResourceSampler
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatus
    {
        public uint Size, Load;
        public ulong Total, Available, PageTotal, PageAvailable;
        public ulong VirtualTotal, VirtualAvailable, ExtendedAvailable;
    }

    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

    [DllImport("kernel32.dll", ExactSpelling = true)]
    private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);

    private (long Idle, long Total, long SampledAt)? previous;

    private int? Cpu()
    {
        if (!GetSystemTimes(out long idle, out long kernel, out long user)) return null;
        long total = kernel + user; // The kernel counter already includes idle time.
        var before = previous;
        long now = Environment.TickCount64;
        previous = (idle, total, now);
        if (before is not { } last || total <= last.Total || now - last.SampledAt > 15000)
            return null;
        return (int)Math.Clamp(Math.Round(100.0 * (1 - (idle - last.Idle) / (double)(total - last.Total))), 0, 100);
    }

    public object Sample()
    {
        var memory = new MemoryStatus { Size = (uint)Marshal.SizeOf<MemoryStatus>() };
        var ok = GlobalMemoryStatusEx(ref memory) && memory.Total > 0;
        return new
        {
            type = "resources",
            cpu = Cpu(),
            ram = ok ? (int?)memory.Load : null,
            totalMiB = ok ? (long?)(memory.Total >> 20) : null,
            availableMiB = ok ? (long?)(memory.Available >> 20) : null,
            uptimeSeconds = Environment.TickCount64 / 1000
        };
    }
}
