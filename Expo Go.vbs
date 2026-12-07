Option Explicit

Dim shell, files, script, quote
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
quote = Chr(34)
script = files.BuildPath(files.GetParentFolderName(WScript.ScriptFullName), "scripts\expo-go-window.ps1")
shell.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -File " & quote & script & quote, 0, False
