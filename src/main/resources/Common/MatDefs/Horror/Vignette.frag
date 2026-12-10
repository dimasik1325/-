#import "Common/ShaderLib/GLSLCompat.glsllib"
#import "Common/ShaderLib/MultiSample.glsllib"

uniform COLORTEXTURE m_Texture;

uniform float m_Intensity;
uniform float m_Softness;
uniform float m_Grain;
uniform float m_Time;
uniform vec4  m_Color;

varying vec2 texCoord;

// Cheap hash based value noise, used for the animated film grain.
float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

void main() {
    vec4 scene = getColor(m_Texture, texCoord);

    // --- vignette -----------------------------------------------------------
    // Elliptical distance from the screen centre, slightly wider than tall.
    vec2 d = (texCoord - vec2(0.5)) * vec2(1.12, 1.0);
    float dist = length(d) * 2.0;
    float inner = clamp(1.0 - m_Softness, 0.05, 0.95);
    float edge = smoothstep(inner, 1.25, dist);
    float amount = clamp(edge * m_Intensity, 0.0, 1.0);

    // Fill the edges with the tint colour (blood red when the stalker is close)
    vec3 tinted = mix(scene.rgb, m_Color.rgb, amount * m_Color.a);
    vec3 col = tinted * (1.0 - amount * 0.80);

    // --- animated film grain ------------------------------------------------
    float n = hash(texCoord * vec2(1920.0, 1080.0) + vec2(m_Time * 63.7, m_Time * 41.3));
    col += (n - 0.5) * m_Grain;

    // --- slight scanline / interlace shimmer --------------------------------
    float scan = sin(texCoord.y * 1400.0 + m_Time * 8.0) * 0.006;
    col += scan * m_Grain;

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
}
