using UnrealBuildTool;
using System.Collections.Generic;
public class FIELDLABTarget : TargetRules
{
    public FIELDLABTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Game;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        ExtraModuleNames.Add("FIELDLAB");
    }
}
