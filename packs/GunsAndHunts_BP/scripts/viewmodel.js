// Generated native 3D configuration; no HUD weapon images.
export const VIEWMODEL = {
  "mode": "extruded_png_3d",
  "muzzle_axis": "-Z",
  "hold": {
    "scale": [
      0.75,
      0.75,
      0.75
    ],
    "position": [
      0,
      0,
      0
    ],
    "rotation": [
      0,
      0,
      0
    ]
  },
  "rig_mode": "player_skeleton",
  "hand_parent": "rightItem",
  "hand_pivot": [
    -6,
    15,
    1
  ],
  "first_person_pose": {
    "guide_arm_rotation": [
      95,
      -45,
      115
    ],
    "camera_aim_rotation": [
      0,
      188,
      0
    ],
    "camera_lift": 2,
    "reference": "https://github.com/Mojang/bedrock-samples/blob/main/resource_pack/animations/player_firstperson.animation.json",
    "note": "1.4.4 reverses first-person yaw by 180 degrees after the user observed the 1.4.3 muzzle facing the camera. Standard non-VR arm compensation and lift are retained. Third-person direction correction remains zero; native result still requires confirmation."
  },
  "first_person_transform": {
    "rotation": [
      "c.is_first_person ? 97.289656 : 0",
      "c.is_first_person ? 61.265596 : 0",
      "c.is_first_person ? -34.889558 : 0"
    ],
    "position": [
      "c.is_first_person ? 1.281713 : 0",
      "c.is_first_person ? -1.203168 : 0",
      "c.is_first_person ? 0.953729 : 0"
    ]
  },
  "hud_weapon_controls": 0,
  "texture_size": [
    256,
    128
  ],
  "max_cubes": 128
};
