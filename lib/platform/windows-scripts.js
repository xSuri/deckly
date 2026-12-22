"use strict";

const HARDWARE_PS = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$board = Get-CimInstance Win32_BaseBoard | Select-Object -First 1
$bios = Get-CimInstance Win32_BIOS | Select-Object -First 1
$cs = Get-CimInstance Win32_ComputerSystem
$vram = @{}
Get-ItemProperty 'HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' | ForEach-Object { if ($_.DriverDesc) { $vram[[string]$_.DriverDesc] = [double]$_.'HardwareInformation.qwMemorySize' } }
$gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object {
  @{ name = [string]$_.Name; driver = [string]$_.DriverVersion; driverDate = $(if ($_.DriverDate) { $_.DriverDate.ToString('yyyy-MM-dd') } else { '' })
     vram = $(if ($vram.ContainsKey([string]$_.Name)) { $vram[[string]$_.Name] } else { [double]$_.AdapterRAM })
     w = [int]$_.CurrentHorizontalResolution; h = [int]$_.CurrentVerticalResolution; hz = [int]$_.CurrentRefreshRate }
})
$ram = @(Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
  @{ size = [double]$_.Capacity; speed = [int]$_.ConfiguredClockSpeed; maxSpeed = [int]$_.Speed; maker = ([string]$_.Manufacturer).Trim(); part = ([string]$_.PartNumber).Trim(); slot = [string]$_.DeviceLocator; type = [int]$_.SMBIOSMemoryType }
})
$slots = (Get-CimInstance Win32_PhysicalMemoryArray | Measure-Object -Property MemoryDevices -Sum).Sum
$disks = @(Get-PhysicalDisk | ForEach-Object { @{ name = [string]$_.FriendlyName; media = [string]$_.MediaType; bus = [string]$_.BusType; size = [double]$_.Size; health = [string]$_.HealthStatus } })
$vols = @(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.Size -gt 0 } | ForEach-Object { @{ id = [string]$_.DeviceID; label = [string]$_.VolumeName; fs = [string]$_.FileSystem; size = [double]$_.Size; free = [double]$_.FreeSpace; type = [int]$_.DriveType } })
$nics = @(Get-NetAdapter -Physical | Where-Object { $_.Status -eq 'Up' } | ForEach-Object { @{ name = [string]$_.Name; desc = [string]$_.InterfaceDescription; speed = [string]$_.LinkSpeed; media = [string]$_.MediaType } })
$mons = @(Get-CimInstance -Namespace root\wmi WmiMonitorID | ForEach-Object {
  $n = (($_.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '')
  $m = (($_.ManufacturerName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ }) -join '')
  @{ name = $n; maker = $m }
})
$audio = @(Get-CimInstance Win32_SoundDevice | Where-Object { $_.Status -eq 'OK' } | ForEach-Object { [string]$_.Name })
$bat = Get-CimInstance Win32_Battery | Select-Object -First 1
@{
  os = @{ name = [string]$os.Caption; version = [string]$os.Version; build = [string]$os.BuildNumber; arch = [string]$os.OSArchitecture; boot = $(if ($os.LastBootUpTime) { $os.LastBootUpTime.ToString('o') } else { '' }) }
  computer = @{ maker = [string]$cs.Manufacturer; model = [string]$cs.Model }
  cpu = @{ name = ([string]$cpu.Name).Trim(); cores = [int]$cpu.NumberOfCores; threads = [int]$cpu.NumberOfLogicalProcessors; mhz = [int]$cpu.MaxClockSpeed; l2 = [int]$cpu.L2CacheSize; l3 = [int]$cpu.L3CacheSize; socket = [string]$cpu.SocketDesignation; maker = [string]$cpu.Manufacturer }
  board = @{ maker = [string]$board.Manufacturer; model = [string]$board.Product; bios = [string]$bios.SMBIOSBIOSVersion; biosDate = $(if ($bios.ReleaseDate) { $bios.ReleaseDate.ToString('yyyy-MM-dd') } else { '' }) }
  gpus = $gpus; ram = $ram; ramSlots = [int]$slots; disks = $disks; volumes = $vols; nics = $nics; monitors = $mons; audio = $audio
  battery = $(if ($bat) { @{ charge = [int]$bat.EstimatedChargeRemaining; status = [int]$bat.BatteryStatus } } else { $null })
} | ConvertTo-Json -Compress -Depth 5
`;

const CPU_TEMP_PS = `
$p = Get-Process -Name 'HWiNFO64','HWiNFO32','HWiNFO' -ErrorAction SilentlyContinue
if (-not $p) { 'off' } else {
  $k = $null
  foreach ($root in 'HKCU:','HKLM:') {
    $k = Get-Item -LiteralPath "$root\\Software\\HWiNFO64\\VSB" -ErrorAction SilentlyContinue
    if ($k) { break }
  }
  if (-not $k) { 'none' } else {
    $c = { param($v) ([string]$v) -replace '[\\t\\r\\n]', ' ' }
    $o = foreach ($n in $k.GetValueNames()) {
      if ($n -match '^Label(\\d+)$') {
        $i = $Matches[1]
        (& $c $k.GetValue("Sensor$i")) + [char]9 + (& $c $k.GetValue($n)) + [char]9 + (& $c $k.GetValue("Value$i")) + [char]9 + (& $c $k.GetValue("ValueRaw$i"))
      }
    }
    if ($o) { $o -join [char]10 } else { 'none' }
  }
}`;

const SENSE_PS = "$f = ''; try { $f = [Deck.Win]::Foreground() } catch { }; $i = -1; try { $i = [Deck.Win]::IdleMs() } catch { }; [string]$i + '#' + $f";

const BOOT_PS = `$e = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Boot'; Id = 27 } -MaxEvents 10 -ErrorAction Stop | Where-Object { [int64]$_.Properties[0].Value -in 0, 1 } | Select-Object -First 1
if ($e) { [DateTimeOffset]::new($e.TimeCreated).ToUnixTimeMilliseconds() } else { 0 }`;

const SCAN_PS = `$n = @(netstat.exe -ano -p TCP) + @(netstat.exe -ano -p TCPv6)
$n -join "\`n"
'@@PROC@@'
Get-Process | ForEach-Object { "$($_.Id)\`t$($_.ProcessName)" }`;

const SERVICE_PS = {
  postgres: `$s = @(Get-Service -Name 'postgresql*' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^postgresql(-x64)?-\\d{1,3}$' } | Sort-Object { [int]($_.Name -replace '^.*-', '') } -Descending)
if ($s.Count) { 'postgres=' + $s[0].Status } else { 'postgres=missing' }`,
};
const serviceScript = (name) => (Object.hasOwn(SERVICE_PS, name) ? SERVICE_PS[name] : "");

module.exports = { HARDWARE_PS, CPU_TEMP_PS, SENSE_PS, BOOT_PS, SCAN_PS, serviceScript };
