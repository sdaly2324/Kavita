using System;
using System.Collections.Generic;
using System.Linq;

namespace Kavita.Services.Scanner;

/// <summary>
/// Decides the new run times of delayed scans when a scan ends. The scan asked for first runs now, the rest wait
/// <see cref="QueuedScanDelay"/> after it, and a second job for the same target is dropped. Each scan end retimes
/// again, so the waiting scans run one after another; the long delay only matters if a retime is ever missed
/// </summary>
public static class DelayedScanRetime
{
    /// <summary>
    /// A scan due this soon is about to run, such as a Hangfire automatic retry that skips the busy check.
    /// Retiming then would start a second scan beside it, so the retime waits for that scan to end instead
    /// </summary>
    public static readonly TimeSpan ImminentScanWindow = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan QueuedScanDelay = TimeSpan.FromHours(3);

    /// <param name="jobs">Scheduled jobs only, see ScanJobExtensions.Delayed</param>
    public static RetimePlan Plan(IEnumerable<ScanJob> jobs, DateTime nowUtc)
    {
        var byTarget = jobs
            .OrderBy(j => j.CreatedAtUtc)
            .GroupBy(j => new { j.Target, j.Force })
            .ToList();

        var deletes = byTarget.SelectMany(g => g.Skip(1)).Select(j => j.JobId).ToList();
        var kept = byTarget.Select(g => g.First()).ToList();
        if (kept.Count == 0) return new RetimePlan([], deletes);

        // The scanner just became free: the next scan runs now. One already due is left alone
        var nextRunAt = Min(RunAt(kept[0]), nowUtc);
        var queuedRunAt = nextRunAt + QueuedScanDelay;

        var moves = kept
            .Select((job, index) => new { job, runAt = index == 0 ? nextRunAt : queuedRunAt })
            .Where(m => RunAt(m.job) != m.runAt)
            .Select(m => new RetimeMove(m.job.JobId, m.runAt))
            .ToList();

        return new RetimePlan(moves, deletes);
    }

    private static DateTime RunAt(ScanJob job)
    {
        return job.RunAtUtc ?? throw new ArgumentException($"Job {job.JobId} is not scheduled, only delayed jobs can be retimed");
    }

    private static DateTime Min(DateTime a, DateTime b) => a <= b ? a : b;
}
