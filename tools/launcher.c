#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <wchar.h>

int studio_window(HINSTANCE instance, const WCHAR *root);

static HANDLE studio_job(void) {
    HANDLE job = CreateJobObjectW(NULL, NULL);
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION opts = {0};
    opts.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if (job && !SetInformationJobObject(job, JobObjectExtendedLimitInformation,
                                        &opts, sizeof opts)) {
        CloseHandle(job);
        return NULL;
    }
    return job;
}

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE previous, PWSTR arguments, int show) {
    static WCHAR root[32768], bin[32768];
    DWORD n = GetModuleFileNameW(NULL, root, 32768);
    if (!n || n > 32500 || !wcsrchr(root, L'\\')) return 1;
    *wcsrchr(root, L'\\') = 0;
    if (!wcscmp(arguments, L"--window")) return studio_window(instance, root);
    wcscpy(bin, root);
    wcscat(bin, L"\\python\\python.exe");
    // Fixed command and absolute executable. No shell, PATH search or arbitrary arguments.
    WCHAR command[] = L"python.exe -I -B -X utf8 engine/app.py --desktop";
    STARTUPINFOW si = {0};
    si.cb = sizeof si;
    PROCESS_INFORMATION pi = {0};
    if (!CreateProcessW(bin, command, NULL, NULL, FALSE,
                        CREATE_NO_WINDOW | CREATE_SUSPENDED,
                        NULL, root, &si, &pi)) {
        MessageBoxW(NULL, L"请完整解压 ImageFusion 文件夹后再启动。", L"ImageFusion Studio", MB_ICONERROR);
        return 1;
    }
    HANDLE job = studio_job();
    if (job) AssignProcessToJobObject(job, pi.hProcess);
    if (ResumeThread(pi.hThread) == (DWORD)-1) TerminateProcess(pi.hProcess, 1);
    CloseHandle(pi.hThread);
    WaitForSingleObject(pi.hProcess, INFINITE);
    DWORD code = 1;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hProcess);
    if (job) CloseHandle(job);
    if (code) MessageBoxW(NULL, L"未能正常启动，请运行 Check.cmd 自检或用 Start.cmd 打开。",
                          L"ImageFusion Studio", MB_ICONERROR);
    return (int)code;
}
