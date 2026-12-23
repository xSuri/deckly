"use strict";

const { psq } = require("./powershell");
const { tr } = require("./i18n");

const TERM_DIR = (dir) =>
  `$d = [Environment]::ExpandEnvironmentVariables('${psq(dir)}'); if ($d -eq '~' -or $d -like '~\\*' -or $d -like '~/*') { $d = $HOME + $d.Substring(1) }`;

function terminalScript(a) {
  const cmd = a.command || "";
  const inner = [];
  if (a.dir) inner.push(TERM_DIR(a.dir), "Set-Location -LiteralPath $d");
  if (cmd && a.run) {
    inner.push(
      `Write-Host ('> ' + '${psq(cmd.split("\n")[0])}') -ForegroundColor DarkCyan`,
      `try { [Microsoft.PowerShell.PSConsoleReadLine]::AddToHistory('${psq(cmd)}') } catch {}`,
      cmd
    );
  } else if (cmd) {
    inner.push(`Register-EngineEvent -SourceIdentifier PowerShell.OnIdle -MaxTriggerCount 1 -Action { [Microsoft.PowerShell.PSConsoleReadLine]::Insert('${psq(cmd)}') } | Out-Null`);
  }
  const encoded = Buffer.from(inner.join("\n") || "$null", "utf16le").toString("base64");

  return [
    a.dir ? `${TERM_DIR(a.dir)}; if (-not (Test-Path -LiteralPath $d -PathType Container)) { throw ('${psq(tr("Nie ma folderu:"))} ' + $d) }; $d = (Resolve-Path -LiteralPath $d).ProviderPath` : "$d = ''",
    `$sh = '${a.shell || "auto"}'`,
    `$has7 = [bool](Get-Command pwsh.exe -ErrorAction SilentlyContinue)`,
    `if ($sh -eq 'auto') { $sh = if ($has7) { 'pwsh' } else { 'powershell' } }`,
    `if ($sh -eq 'pwsh' -and -not $has7) { throw '${psq(tr("PowerShell 7 nie jest zainstalowany. Wybierz Windows PowerShell"))}' }`,
    `$exe = @{ pwsh = 'pwsh.exe'; powershell = 'powershell.exe'; cmd = 'cmd.exe' }[$sh]`,
    `if ($sh -eq 'cmd') {`,
    `  $k = if ($d) { 'cd /d "' + $d + '"' } else { '' }`,
    `  $c = '${psq(cmd.replace(/\r?\n/g, " & "))}'`,
    `  if ($c) { $k = if ($k) { $k + ' && ' + $c } else { $c } }`,
    `  $cl = if ($k) { @('/k', $k) } else { @() }`,
    `} else { $cl = @('-NoExit', '-EncodedCommand', '${encoded}') }`,
    `$wt = '${a.window || "tab"}' -ne 'console' -and [bool](Get-Command wt.exe -ErrorAction SilentlyContinue)`,
    `if ($wt) { $p = @{ FilePath = 'wt.exe'; ArgumentList = @('-w', '${a.window === "window" ? "new" : "0"}', 'nt', $exe) + @($cl | ForEach-Object { $_ -replace ';', '\\;' }) } }`,
    `else { $p = @{ FilePath = $exe }; if ($cl.Count) { $p.ArgumentList = $cl } }`,
    a.admin
      ?
        [
          `$p.Verb = 'RunAs'`,
          `$global:DeckBg = @(@($global:DeckBg) | Where-Object { $_ } | Where-Object { if ($_.InvocationStateInfo.State -in 'Completed', 'Failed', 'Stopped') { $_.Dispose(); $false } else { $true } })`,
          `$r = [PowerShell]::Create(); [void]$r.AddScript({ param($p) Start-Process @p }).AddArgument($p); [void]$r.BeginInvoke(); $global:DeckBg += $r`,
        ].join("\n")
      : `Start-Process @p`,
    `if ($wt) { 'wt' } else { 'console' }`,
  ].join("\n");
}

function taskScript(a) {
  return [
    "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }",
    "$OutputEncoding = [Text.Encoding]::UTF8",
    "$ProgressPreference = 'SilentlyContinue'",
    "if ($PSStyle) { $PSStyle.OutputRendering = 'PlainText' }",
    a.dir ? TERM_DIR(a.dir) : "$d = $HOME",
    `if (-not (Test-Path -LiteralPath $d -PathType Container)) { [Console]::Error.WriteLine('${psq(tr("Nie ma folderu:"))} ' + $d); exit 1 }`,
    "Set-Location -LiteralPath $d",
    "$global:LASTEXITCODE = 0",
    `try { $run = [scriptblock]::Create('${psq(`${a.command}\n$global:DeckOk = $?`)}') } catch { [Console]::Error.WriteLine($_.Exception.InnerException.Errors[0].Message); exit 1 }`,
    ". $run",
    "if ($LASTEXITCODE) { exit $LASTEXITCODE }; if (-not $global:DeckOk) { exit 1 }; exit 0",
  ].join("\n");
}

module.exports = { terminalScript, taskScript };
