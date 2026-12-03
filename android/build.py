"""Build the offline Android app with JDK 17 and the official Android SDK tools.
Run: python android/build.py --java-home E:/CubeMX/jre
Tool downloads, intermediates and this app's private signing key stay in .android-build/.
Keep that directory's signing/ folder to sign future updates with the same identity.
"""
from pathlib import Path
import argparse
import hashlib
import os
import secrets
import shutil
import subprocess
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / '.android-build'

def run(args, **kwargs):
    result = subprocess.run([str(x) for x in args], cwd=ROOT, capture_output=True,
                            text=True, encoding='utf-8', errors='replace', **kwargs)
    if result.returncode:
        raise RuntimeError(result.stdout[-5000:] + result.stderr[-5000:])
    return result.stdout

def tools(name, url, required):
    destination = CACHE / 'tools' / name
    matches = list(destination.rglob(required)) if destination.exists() else []
    if not matches:
        archive = destination.with_suffix('.zip')
        archive.parent.mkdir(parents=True, exist_ok=True)
        if not archive.exists():
            print('Downloading official Android SDK:', name, flush=True)
            partial = archive.with_suffix('.partial')
            with urllib.request.urlopen(url, timeout=45) as response, partial.open('wb') as output:
                shutil.copyfileobj(response, output)
            partial.replace(archive)
        with zipfile.ZipFile(archive) as z:
            z.extractall(destination)
        matches = list(destination.rglob(required))
    if len(matches) != 1:
        raise RuntimeError('Could not locate SDK tool: ' + required)
    return matches[0].parent

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--java-home', default=os.environ.get('FOGGY_JAVA_HOME', 'E:/CubeMX/jre'))
    parser.add_argument('--output', default='雾图-相册直达版.apk')
    args = parser.parse_args()
    java_dir = Path(args.java_home) / 'bin'
    executable = '.exe' if os.name == 'nt' else ''
    java = java_dir / ('java' + executable)
    javac = java_dir / ('javac' + executable)
    if not java.exists() or not javac.exists():
        raise RuntimeError('Pass a JDK 17 directory with --java-home.')
    platform = tools('platform', 'https://dl.google.com/android/repository/platform-35_r02.zip', 'android.jar')
    buildtools = tools('build-tools', 'https://dl.google.com/android/repository/build-tools_r35_windows.zip', 'aapt2.exe')
    if not (ROOT / 'dist/index.html').exists():
        raise RuntimeError('Run npm run build first.')
    work = CACHE / 'build'
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    validation = work / 'validation'
    validation.mkdir()
    run([javac, '-encoding', 'UTF-8', '-d', validation,
         ROOT / 'android/java/app/foggy/pictures/SaveValidation.java',
         ROOT / 'android/tests/app/foggy/pictures/SaveValidationTest.java'])
    print(run([java, '-cp', validation, 'app.foggy.pictures.SaveValidationTest']).strip())
    classes = work / 'classes'
    classes.mkdir()
    dex = work / 'dex'
    dex.mkdir()
    assets = work / 'assets'
    shutil.copytree(ROOT / 'dist', assets / 'web')
    aapt = buildtools / 'aapt2.exe'
    compiled = work / 'resources.zip'
    unsigned = work / 'unsigned.apk'
    aligned = work / 'aligned.apk'
    run([aapt, 'compile', '--dir', ROOT / 'android/res', '-o', compiled])
    run([aapt, 'link', '-o', unsigned, '-I', platform / 'android.jar',
         '--manifest', ROOT / 'android/AndroidManifest.xml', '-A', assets,
         '--min-sdk-version', '24', '--target-sdk-version', '35',
         '--version-code', '3', '--version-name', '1.2.0', compiled])
    sources = list((ROOT / 'android/java').rglob('*.java'))
    run([javac, '-encoding', 'UTF-8', '-source', '8', '-target', '8',
         '-classpath', platform / 'android.jar', '-d', classes, *sources])
    jar = work / 'classes.jar'
    with zipfile.ZipFile(jar, 'w', zipfile.ZIP_DEFLATED) as z:
        for file in classes.rglob('*.class'):
            z.write(file, file.relative_to(classes).as_posix())
    run([java, '-cp', buildtools / 'lib/d8.jar', 'com.android.tools.r8.D8',
         '--release', '--min-api', '24', '--lib', platform / 'android.jar', '--output', dex, jar])
    with zipfile.ZipFile(unsigned, 'a', zipfile.ZIP_DEFLATED) as z:
        z.write(dex / 'classes.dex', 'classes.dex')
    run([buildtools / 'zipalign.exe', '-f', '-p', '4', unsigned, aligned])
    signing = CACHE / 'signing'
    signing.mkdir(exist_ok=True)
    key = signing / 'foggy.p12'
    password_file = signing / 'password.txt'
    if not key.exists():
        if not password_file.exists():
            password_file.write_text(secrets.token_urlsafe(32), encoding='utf-8')
            password_file.chmod(0o600)
        env = os.environ.copy()
        env['FOGGY_SIGNING_PASSWORD'] = password_file.read_text(encoding='utf-8').strip()
        run([java_dir / ('keytool' + executable), '-genkeypair', '-storetype', 'PKCS12',
             '-keystore', key, '-alias', 'foggy', '-keyalg', 'RSA', '-keysize', '3072',
             '-validity', '10000', '-dname', 'CN=Foggy Pictures',
             '-storepass:env', 'FOGGY_SIGNING_PASSWORD', '-keypass:env', 'FOGGY_SIGNING_PASSWORD'], env=env)
        key.chmod(0o600)
    if not password_file.exists():
        raise RuntimeError('The signing key password file is missing; restore it from your local backup.')
    output = ROOT / args.output
    run([java, '-jar', buildtools / 'lib/apksigner.jar', 'sign', '--ks', key,
         '--ks-key-alias', 'foggy', '--ks-pass', 'file:' + str(password_file),
         '--out', output, aligned])
    verification = run([java, '-jar', buildtools / 'lib/apksigner.jar', 'verify', '--verbose', output])
    print(verification.strip())
    with zipfile.ZipFile(output) as z:
        for file in (ROOT / 'dist').rglob('*'):
            if file.is_file() and z.read('assets/web/' + file.relative_to(ROOT / 'dist').as_posix()) != file.read_bytes():
                raise RuntimeError('Packaged web files do not match dist.')
    print('APK:', output)
    print('SHA-256:', hashlib.sha256(output.read_bytes()).hexdigest())

if __name__ == '__main__':
    main()
