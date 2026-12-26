import * as THREE from 'three';

/**
 * The pattern of a helmet lamp (hot centre, one faint reflector ring, soft rim), worked out for every spot that casts shadows. As a picture
 * on each lamp it cost four textures in every material, and many browsers allow only 16 in all: see dev/samplers.mjs.
 */
const AT = '#undef SPOT_LIGHT_MAP_INDEX', chunk = THREE.ShaderChunk as Record<string, string>;
const was = chunk.lights_fragment_begin!;
if (!was.includes('kBeam')) {
  if (!was.includes(AT)) throw new Error('three has changed its spot light loop: see view/beam.ts');
  chunk.lights_fragment_begin = was.replace(AT, `#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			{
				float kBeam = clamp( dot( directLight.direction, spotLight.direction ), 0.05, 1.0 ), kEdge = spotLight.coneCos;
				float kR0 = sqrt( max( 0.0, 1.0 - kBeam * kBeam ) ) / kBeam * kEdge / sqrt( max( 1e-4, 1.0 - kEdge * kEdge ) );
				float kV0 = ( 0.20 + 0.8 * exp( - kR0 * kR0 * 9.0 ) + 0.10 * exp( - ( kR0 - 0.62 ) * ( kR0 - 0.62 ) * 160.0 ) ) * ( 1.0 - smoothstep( 0.72, 0.98, kR0 ) );
				directLight.color *= kV0 * vec3( 1.0, 0.967, 0.914 );
			}
		#endif
		${AT}`);
}
