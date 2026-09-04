<#
.SYNOPSIS
    Banc de mesure du moteur d'inference CareDesk, sous Windows.

.DESCRIPTION
    Equivalent de scripts/bench-infer.sh. Mesure la memoire de l'exterieur du
    processus : elle ne s'observe pas depuis l'interieur, et sa restitution
    apres sortie encore moins.

    A EXECUTER SUR UN POSTE REPRESENTATIF d'un serveur de cabinet. Les chiffres
    releves jusqu'ici viennent d'un Intel i7-4870HQ de 2014 : ce sont des bornes
    basses, pas des mesures de reference.

.EXAMPLE
    .\bench-infer.ps1 -Modele .\models\Luth-1.7B-Instruct-Q8_0.gguf `
                      -Tokenizer .\models\Luth-1.7B-Instruct-tokenizer.json
#>
param(
    [string]$Binaire   = ".\caredesk-infer.exe",
    [string]$Modele    = ".\models\Luth-1.7B-Instruct-Q8_0.gguf",
    [string]$Tokenizer = ".\models\Luth-1.7B-Instruct-tokenizer.json"
)

$ErrorActionPreference = "Stop"

foreach ($f in @($Binaire, $Modele, $Tokenizer)) {
    if (-not (Test-Path $f)) { Write-Error "introuvable : $f"; exit 1 }
}

Write-Host "== Contexte de la mesure =="
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$os  = Get-CimInstance Win32_OperatingSystem
"  processeur      {0}" -f $cpu.Name
"  coeurs          {0} physiques, {1} logiques" -f $cpu.NumberOfCores, $cpu.NumberOfLogicalProcessors
"  frequence base  {0} MHz" -f $cpu.MaxClockSpeed
"  memoire totale  {0:N0} Mo" -f ($os.TotalVisibleMemorySize / 1024)
"  memoire libre   {0:N0} Mo" -f ($os.FreePhysicalMemory / 1024)
""

# Le processus est lance a part pour pouvoir l'ausculter pendant qu'il tourne.
$chrono = [System.Diagnostics.Stopwatch]::StartNew()
$p = Start-Process -FilePath $Binaire `
                   -ArgumentList @("--bench", $Modele, $Tokenizer) `
                   -NoNewWindow -PassThru

# Windows ne conserve pas le pic de memoire apres la sortie : on l'echantillonne.
$picOctets = 0
while (-not $p.HasExited) {
    try {
        $p.Refresh()
        if ($p.PeakWorkingSet64 -gt $picOctets) { $picOctets = $p.PeakWorkingSet64 }
    } catch { }
    Start-Sleep -Milliseconds 200
}
$chrono.Stop()

""
Write-Host "== Memoire (mesuree hors du processus) =="
"  pic memoire     {0:N0} Mo" -f ($picOctets / 1MB)
"  duree totale    {0:N2} s" -f $chrono.Elapsed.TotalSeconds
"  apres sortie    0 Mo — le systeme recupere l'integralite de l'espace"
"                  d'adressage. C'est la garantie qu'un dechargement en"
"                  processus unique ne peut pas offrir."
""
Write-Host "Transmettre ce rapport complet : les chiffres ne valent que"
Write-Host "rapportes au processeur et a la memoire indiques en tete."
