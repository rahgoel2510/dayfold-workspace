$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$action = $env:DAYFOLD_ACTION
$limit = [int]$env:DAYFOLD_LIMIT
$chars = [int]$env:DAYFOLD_CHARS
$olMail = 43
try {
  $ol = New-Object -ComObject Outlook.Application
  $ns = $ol.GetNamespace('MAPI')

  function Get-Smtp($m) {
    try {
      if ($m.SenderEmailType -eq 'EX') {
        $u = $m.Sender.GetExchangeUser()
        if ($u) { return [string]$u.PrimarySmtpAddress }
      }
    } catch {}
    return [string]$m.SenderEmailAddress
  }

  function Convert-Mail($m, $max) {
    $body = ''
    try { $body = [string]$m.Body } catch {}
    $body = ($body -replace '\s+', ' ').Trim()
    if ($body.Length -gt $max) { $body = $body.Substring(0, $max) }
    [ordered]@{
      entryId        = [string]$m.EntryID
      subject        = [string]$m.Subject
      senderName     = [string]$m.SenderName
      senderEmail    = (Get-Smtp $m)
      receivedAt     = $m.ReceivedTime.ToUniversalTime().ToString('o')
      unread         = [bool]$m.UnRead
      importance     = [int]$m.Importance
      hasAttachments = ($m.Attachments.Count -gt 0)
      flagged        = ($m.FlagStatus -eq 2)
      preview        = $body
    }
  }

  $result = $null
  switch ($action) {
    'list_unread' {
      $items = $ns.GetDefaultFolder(6).Items
      $items.Sort('[ReceivedTime]', $true)
      $f = $items.Restrict('[UnRead] = true')
      $out = New-Object System.Collections.ArrayList
      $m = $f.GetFirst()
      while ($null -ne $m -and $out.Count -lt $limit) {
        if ($m.Class -eq $olMail) { [void]$out.Add((Convert-Mail $m $chars)) }
        $m = $f.GetNext()
      }
      $result = $out
    }
    'list_recent' {
      $since = (Get-Date).AddDays(-[int]$env:DAYFOLD_DAYS)
      $items = $ns.GetDefaultFolder(6).Items
      $items.Sort('[ReceivedTime]', $true)
      $out = New-Object System.Collections.ArrayList
      $m = $items.GetFirst()
      while ($null -ne $m -and $out.Count -lt $limit) {
        if ($m.Class -eq $olMail) {
          if ($m.ReceivedTime -lt $since) { break }
          [void]$out.Add((Convert-Mail $m $chars))
        }
        $m = $items.GetNext()
      }
      $result = $out
    }
    'search' {
      $q = $env:DAYFOLD_QUERY
      $items = $ns.GetDefaultFolder(6).Items
      $items.Sort('[ReceivedTime]', $true)
      $out = New-Object System.Collections.ArrayList
      $scanned = 0
      $m = $items.GetFirst()
      while ($null -ne $m -and $out.Count -lt $limit -and $scanned -lt 500) {
        $scanned++
        if ($m.Class -eq $olMail) {
          $hay = "$($m.Subject) $($m.SenderName) $($m.SenderEmailAddress) $($m.Body)"
          if ($hay.IndexOf($q, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
            [void]$out.Add((Convert-Mail $m $chars))
          }
        }
        $m = $items.GetNext()
      }
      $result = $out
    }
    'get' {
      $m = $ns.GetItemFromID($env:DAYFOLD_ENTRY_ID)
      if ($m.Class -ne $olMail) { throw 'Item is not an email.' }
      $result = Convert-Mail $m $chars
    }
    'display' {
      # Opens the real item in its own Outlook window and brings it to the front.
      $m = $ns.GetItemFromID($env:DAYFOLD_ENTRY_ID)
      $m.Display($false)
      try { $m.GetInspector.Activate() } catch {}
      $result = [ordered]@{ ok = $true; subject = [string]$m.Subject }
    }
    'mark_read' {
      $m = $ns.GetItemFromID($env:DAYFOLD_ENTRY_ID)
      if ($m.Class -ne $olMail) { throw 'Item is not an email.' }
      $m.UnRead = $false
      $m.Save()
      $result = [ordered]@{ ok = $true }
    }
    default { throw "Unknown action: $action" }
  }

  if ($result -is [System.Collections.IList]) {
    [Console]::Out.Write((ConvertTo-Json -InputObject @($result.ToArray()) -Depth 4 -Compress))
  } else {
    [Console]::Out.Write((ConvertTo-Json -InputObject $result -Depth 4 -Compress))
  }
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
}
