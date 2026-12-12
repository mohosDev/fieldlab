using UnrealBuildTool;
using System.Collections.Generic;
public class FIELDLABEditorTarget : TargetRules
{
    public FIELDLABEditorTarget(TargetInfo Target) : base(Target)
    {
        Type = TargetType.Editor;
        DefaultBuildSettings = BuildSettingsVersion.Latest;
        ExtraModuleNames.Add("FIELDLAB");
    }
}
