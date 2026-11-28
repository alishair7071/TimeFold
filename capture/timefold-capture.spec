# PyInstaller build recipe for the packaged capture executable.
# Run via `pnpm build` (scripts/build.ts), which calls:
#   .venv/Scripts/pyinstaller timefold-capture.spec --noconfirm --distpath dist --workpath build
#
# One-folder mode (EXE + COLLECT), not --onefile. A one-file exe is a launcher
# that unpacks to a temp dir and starts a *second* process. Killing one of the
# two in Task Manager orphans the other, and startup pays for unpacking every
# time. One-folder is a single process that starts instantly.
# ruff: noqa

a = Analysis(
    ["src/timefold_capture/__main__.py"],
    # Import from source directly rather than relying on the venv's editable
    # installs, which PyInstaller's import analysis does not always follow.
    pathex=["src", "../contracts/py"],
    hiddenimports=[],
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
