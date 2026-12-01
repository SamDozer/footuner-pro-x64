On Error Resume Next

If (WScript.Arguments.Count <> 2) Then
	WScript.Quit
End If

url = WScript.Arguments(0)
file = WScript.Arguments(1)

Set objFSO = CreateObject("Scripting.FileSystemObject")
If objFSO.FileExists(file) Then
	Set objFSO = Nothing
	WScript.Quit
End If

Set objXMLHTTP = CreateObject("MSXML2.ServerXMLHTTP.6.0")
If Err.Number <> 0 Then
	Err.Clear
	Set objXMLHTTP = CreateObject("MSXML2.XMLHTTP")
Else
	objXMLHTTP.setTimeouts 5000, 5000, 8000, 10000
End If

objXMLHTTP.open "GET", url, False
objXMLHTTP.setRequestHeader "User-Agent", "foobar2000_footuner/2.24"
objXMLHTTP.send()

If Err.Number = 0 And objXMLHTTP.Status = 200 Then
	Set objADOStream = CreateObject("ADODB.Stream")
	objADOStream.Open
	objADOStream.Type = 1
	objADOStream.Write objXMLHTTP.ResponseBody
	objADOStream.Position = 0
	objADOStream.SaveToFile file, 2
	objADOStream.Close
	Set objADOStream = Nothing
End If

Set objFSO = Nothing
Set objXMLHTTP = Nothing
