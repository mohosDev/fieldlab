#pragma once
#include <algorithm>
#include <string>
#include <vector>

namespace Fieldlab
{
enum class ScanState { Off, Booting, Online, Initializing, Ready, Stabilizing, Capturing, Grabbing, Checking };

class ScanWorkflow
{
public:
    ScanState State = ScanState::Off;
    bool WifiConnected = false;
    bool BrowserConnected = false;
    bool Placed = false;
    bool Initialized = false;
    bool UseGcp = false;
    double Remaining = 0;
    double RecordedSeconds = 0;
    int CompletedProjects = 0;
    std::string Hint = "Turn on MASTER.";
    std::vector<int> Observations;

    bool Power()
    {
        if (IsBusy()) return Reject("Stop recording and wait for the data check first.");
        if (State != ScanState::Off)
        {
            State = ScanState::Off;
            WifiConnected = BrowserConnected = Initialized = false;
            Hint = "Device off.";
            return true;
        }
        State = ScanState::Booting;
        Remaining = 5;
        Hint = "Starting Q15. Wait for MASTER to become ready.";
        return true;
    }

    bool ConnectWifi(const std::string& Password)
    {
        if (State == ScanState::Off || State == ScanState::Booting) return Reject("Wait for MASTER to finish starting.");
        if (Password != "12345678") return Reject("Incorrect Wi-Fi password.");
        WifiConnected = true;
        Hint = "Wi-Fi connected. Open 192.168.95.110:8888 in the phone browser.";
        return true;
    }

    bool OpenBrowser(const std::string& Address)
    {
        if (!WifiConnected) return Reject("Connect the phone to the device Wi-Fi first.");
        if (Address != "192.168.95.110:8888" && Address != "http://192.168.95.110:8888" && Address != "http://192.168.95.110:8888/")
            return Reject("Enter 192.168.95.110:8888.");
        BrowserConnected = true;
        Hint = "Place the device on the ground and choose System > Init System.";
        return true;
    }

    bool Initialize(bool Moving)
    {
        if (!BrowserConnected) return Reject("Open the device in the phone browser first.");
        if (IsBusy() || State == ScanState::Off) return Reject("Wait for the current operation.");
        if (!Placed || Moving) return Reject("Place the device on the ground and remain still.");
        State = ScanState::Initializing; Remaining = 2;
        Hint = "Initializing LiDAR and IMU. Keep the device still.";
        return true;
    }

    bool Start(bool HasProjectName)
    {
        if (!HasProjectName) return Reject("Enter a project name first.");
        if (!Initialized || State != ScanState::Ready) return Reject("Complete Init System first.");
        if (!BrowserConnected || !WifiConnected) return Reject("Reconnect the phone to the device.");
        if (!Placed) return Reject("Start with the device on the ground.");
        RecordedSeconds = 0; Observations.clear();
        State = ScanState::Stabilizing; Remaining = 15;
        Hint = "Start accepted. Stand still for 15 seconds.";
        return true;
    }

    bool Grab(int Index, double DistanceMetres)
    {
        if (State != ScanState::Capturing || !UseGcp) return Reject("Grab GCP requires an active GCP project.");
        if (DistanceMetres > .45) return Reject("Move within 45 cm of the target.");
        if (std::find(Observations.begin(), Observations.end(), Index) != Observations.end()) return Reject("This GCP is already recorded.");
        PendingGcp = Index; State = ScanState::Grabbing; Remaining = 1;
        Hint = "Lower the device to the GCP and remain still.";
        return true;
    }

    bool Stop()
    {
        if (State != ScanState::Capturing) return Reject("There is no active recording to stop.");
        State = ScanState::Checking; Remaining = 2;
        Hint = "Closing project files and checking data.";
        return true;
    }

    void Tick(double Seconds, bool Moving)
    {
        if (Seconds <= 0) return;
        if (State == ScanState::Capturing) { RecordedSeconds += Seconds; return; }
        if (State == ScanState::Initializing || State == ScanState::Stabilizing || State == ScanState::Grabbing)
        {
            if (Moving || ((State != ScanState::Grabbing) && !Placed))
            {
                Remaining = State == ScanState::Initializing ? 2 : State == ScanState::Stabilizing ? 15 : 1;
                Hint = "Movement detected. The standstill timer has restarted.";
                return;
            }
        }
        if (Remaining <= 0) return;
        Remaining = std::max(0.0, Remaining - Seconds);
        if (Remaining > 0) return;
        switch (State)
        {
            case ScanState::Booting: State = ScanState::Online; Hint = "MASTER ready. Connect the phone Wi-Fi."; break;
            case ScanState::Initializing: State = ScanState::Ready; Initialized = true; Hint = "Init system successfully! Open Project and choose Start."; break;
            case ScanState::Stabilizing: State = ScanState::Capturing; Hint = "Recording. Pick up the device and walk steadily."; break;
            case ScanState::Grabbing: State = ScanState::Capturing; Observations.push_back(PendingGcp); Hint = "GCP recorded. Continue your route."; break;
            case ScanState::Checking: State = ScanState::Ready; CompletedProjects++; Hint = "Data check successfully!"; break;
            default: break;
        }
    }

    bool IsBusy() const
    {
        return State == ScanState::Initializing || State == ScanState::Stabilizing || State == ScanState::Capturing || State == ScanState::Grabbing || State == ScanState::Checking;
    }
private:
    int PendingGcp = 0;
    bool Reject(const char* Message) { Hint = Message; return false; }
};
}
