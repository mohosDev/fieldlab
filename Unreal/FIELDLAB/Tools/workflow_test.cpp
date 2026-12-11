#include "../Source/FIELDLAB/Runtime/ScanWorkflow.h"
#include <cassert>
#include <iostream>
int main()
{
    Fieldlab::ScanWorkflow Workflow;
    assert(!Workflow.ConnectWifi("12345678"));
    assert(Workflow.Power());
    Workflow.Tick(5, false);
    assert(!Workflow.ConnectWifi("incorrect"));
    assert(Workflow.ConnectWifi("12345678"));
    assert(!Workflow.OpenBrowser("https://example.com"));
    assert(Workflow.OpenBrowser("192.168.95.110:8888"));
    assert(!Workflow.Initialize(false));
    Workflow.Placed = true;
    assert(Workflow.Initialize(false));
    Workflow.Tick(1, false); Workflow.Tick(1, true);
    assert(Workflow.Remaining == 2);
    Workflow.Tick(2, false);
    assert(Workflow.Start(true));
    Workflow.Tick(14, false);
    assert(Workflow.State == Fieldlab::ScanState::Stabilizing);
    Workflow.Tick(1, false); Workflow.Placed = false;
    Workflow.Tick(10, true);
    assert(Workflow.RecordedSeconds == 10);
    Workflow.Tick(0, false);
    assert(Workflow.RecordedSeconds == 10);
    assert(!Workflow.Grab(1, .2));
    Workflow.UseGcp = true;
    assert(!Workflow.Grab(1, .5));
    assert(Workflow.Grab(1, .2)); Workflow.Tick(1, false);
    assert(Workflow.Observations.size() == 1);
    assert(!Workflow.Grab(1, .2));
    assert(Workflow.Stop()); Workflow.Tick(2, false);
    assert(Workflow.CompletedProjects == 1);
    assert(Workflow.Power());
    std::cout << "Q15 native workflow checks passed\n";
}
