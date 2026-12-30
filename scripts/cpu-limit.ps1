param([Parameter(Mandatory=$true)][int]$TargetProcessId, [double]$Cores = 0.1)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"
if ($Cores -le 0 -or $Cores -gt 1) { throw 'CPU cores must be in (0, 1].' }
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class SyncTeamCpuJob {
  [StructLayout(LayoutKind.Sequential)] struct Rate { public uint Flags; public uint CpuRate; }
  [StructLayout(LayoutKind.Sequential)] struct BasicLimits {
    public long ProcessTime, JobTime;
    public uint Flags;
    public UIntPtr MinWorkingSet, MaxWorkingSet;
    public uint ActiveProcesses;
    public UIntPtr Affinity;
    public uint Priority, Scheduling;
  }
  [StructLayout(LayoutKind.Sequential)] struct ExtendedLimits {
    public BasicLimits Basic;
    public ulong ReadOperations, WriteOperations, OtherOperations, ReadBytes, WriteBytes, OtherBytes;
    public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
  }
  [DllImport("kernel32.dll", SetLastError=true)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Rate rate, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref ExtendedLimits limits, uint size);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job, int kind, out ExtendedLimits limits, uint size, IntPtr length);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] public static extern uint GetActiveProcessorCount(ushort group);
  public static IntPtr Attach(int pid, uint rate) {
    IntPtr job = CreateJobObject(IntPtr.Zero, null);
    if (job == IntPtr.Zero) throw new Win32Exception();
    try {
      Rate limits = new Rate { Flags = 5, CpuRate = rate }; // ENABLE | HARD_CAP
      if (!SetInformationJobObject(job, 15, ref limits, (uint)Marshal.SizeOf(limits))) throw new Win32Exception();
      var memory = new ExtendedLimits {
        Basic = new BasicLimits { Flags = 0x200 }, // JOB_OBJECT_LIMIT_JOB_MEMORY
        JobMemory = new UIntPtr(512000000)
      };
      if (!SetInformationJobObject(job, 9, ref memory, (uint)Marshal.SizeOf(memory))) throw new Win32Exception();
      using (var process = System.Diagnostics.Process.GetProcessById(pid)) {
        if (!AssignProcessToJobObject(job, process.Handle)) throw new Win32Exception();
      }
      return job;
    } catch { CloseHandle(job); throw; }
  }
  public static void Release(IntPtr job) { CloseHandle(job); }
  public static ulong PeakMemory(IntPtr job) {
    ExtendedLimits limits;
    if (!QueryInformationJobObject(job, 9, out limits, (uint)Marshal.SizeOf(typeof(ExtendedLimits)), IntPtr.Zero)) throw new Win32Exception();
    return limits.PeakJobMemory.ToUInt64();
  }
}
'@
$processors = [SyncTeamCpuJob]::GetActiveProcessorCount(65535)
# Windows enforces processor cycles rather than Linux CPU-time periods. Keep
# 10% calibration headroom: the uncushioned 0.0996-core setting measured 0.104
# CPU seconds/second on this hybrid CPU in the busy-loop calibration.
$rate = [uint32][Math]::Floor($Cores * 9000 / $processors)
if ($rate -lt 1) { throw 'CPU rate is below Windows job resolution.' }
$job = [SyncTeamCpuJob]::Attach($TargetProcessId, $rate)
try {
  @{type='cpu-limit'; pid=$TargetProcessId; requestedCores=$Cores; calibrationHeadroom=0.1; logicalProcessors=$processors; ratePerTenThousand=$rate; effectiveCores=($rate * $processors / 10000); jobMemoryLimitBytes=512000000; mechanism='Windows Job Object ENABLE | HARD_CAP; all process threads';} | ConvertTo-Json -Compress
  [Console]::Out.Flush()
  $target = [System.Diagnostics.Process]::GetProcessById($TargetProcessId)
  do {
    $exited = $target.WaitForExit(2000)
    @{type='job-memory'; peakJobMemoryBytes=[SyncTeamCpuJob]::PeakMemory($job)} | ConvertTo-Json -Compress
    [Console]::Out.Flush()
  } while (-not $exited)
} finally { [SyncTeamCpuJob]::Release($job) }
