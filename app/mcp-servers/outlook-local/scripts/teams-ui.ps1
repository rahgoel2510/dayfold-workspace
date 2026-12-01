$ErrorActionPreference = 'Stop'
# Reads the chat list of the Microsoft Teams desktop app through Windows UI Automation.
# No sign-in, no Microsoft 365 access, nothing leaves this PC. Needs the Teams window to be open.
# Values come in through environment variables (DAYFOLD_ACTION, DAYFOLD_TITLE), never into the script text.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

function Out-Json($o) { $o | ConvertTo-Json -Compress -Depth 4 }

$procs = @(Get-Process -Name 'ms-teams', 'Teams' -ErrorAction SilentlyContinue)
if ($procs.Count -eq 0) { Out-Json @{ running = $false; window = $false; names = @() }; exit 0 }

$p = $procs | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { Out-Json @{ running = $true; window = $false; names = @() }; exit 0 }

$root = [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
$cond = New-Object System.Windows.Automation.PropertyCondition(
  [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
  [System.Windows.Automation.ControlType]::TreeItem)
$items = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)

switch ($env:DAYFOLD_ACTION) {
  'list' {
    $names = @()
    foreach ($e in $items) { $n = $e.Current.Name; if ($n) { $names += $n } }
    Out-Json @{ running = $true; window = $true; names = $names }
  }
  'open' {
    $title = $env:DAYFOLD_TITLE
    $hit = $null
    foreach ($e in $items) {
      if ($title -and $e.Current.Name.Contains($title)) { $hit = $e; break }
    }
    if (-not $hit) { Out-Json @{ running = $true; window = $true; opened = $false }; exit 0 }
    $sel = $null
    if ($hit.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$sel)) {
      $sel.Select()
    } else {
      $inv = $null
      if ($hit.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv)) { $inv.Invoke() }
      else { $hit.SetFocus() }
    }
    Out-Json @{ running = $true; window = $true; opened = $true }
  }
  default { throw "Unknown action: $($env:DAYFOLD_ACTION)" }
}
