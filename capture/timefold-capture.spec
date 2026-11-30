# PyInstaller build recipe for the packaged capture executable.
# Run via `pnpm build` (scripts/build.ts), which calls:
#   .venv/Scripts/pyinstaller timefold-capture.spec --noconfirm --distpath dist --workpath build
#
# One-folder mode (EXE + COLLECT), not --onefile. A one-file exe is a launcher
# that unpacks to a temp dir and starts a *second* process. Killing one of the
# two in Task Manager orphans the other, and startup pays for unpacking every
# time. One-folder is a single process that starts instantly.
# ruff: noqa

# comtypes writes Python code for a COM library the first time it is used. An
# installed program can't do that, so it happens here and is packaged.
import comtypes.client

comtypes.client.GetModule("UIAutomationCore.dll")
import comtypes.gen, pathlib

COM_MODULES = ["comtypes.gen"] + [
    f"comtypes.gen.{p.stem}"
    for folder in comtypes.gen.__path__
    for p in pathlib.Path(folder).glob("*.py")
    if p.stem != "__init__"
]

a = Analysis(
    ["src/timefold_capture/__main__.py"],
    # Import from source directly rather than relying on the venv's editable
    # installs, which PyInstaller's import analysis does not always follow.
    pathex=["src", "../contracts/py"],
    # Imported inside a function, after COM is configured (text_reader.py), and
    # generated rather than shipped: the analysis can't find it by itself.
    hiddenimports=["comtypes.client", "comtypes.stream", *COM_MODULES],
    excludes=["tkinter", "unittest", "pydoc", "pytest"],
    noarchive=False,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="timefold-capture",
    # console=True is required. A windowed (GUI-subsystem) exe has no stdin or
    # stdout handles at all, and capture's whole interface is stdin and stdout.
    # Core spawns it with windowsHide, so no console window ever appears.
    console=True,
    upx=False,
)

coll = COLLECT(exe, a.binaries, a.datas, name="timefold-capture", upx=False)
