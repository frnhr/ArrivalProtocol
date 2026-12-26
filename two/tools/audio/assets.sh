#!/bin/sh
# Cuts the four recorded beds out of NASA's originals. Usage: assets.sh <download dir> <public/assets/audio>
set -e
S=$1; O=$2; B=https://assets.science.nasa.gov/content/dam/science/psd
get() { [ -f "$S/$1" ] || curl -sf -o "$S/$1" "$2"; }
get drive90.wav $B/mars/downloadable_items/4/5/45856_FILTERED_HIGHLIGHTS_-_Sol16RoverDriveHighlights.wav
get drive16.mp3 $B/mars/downloadable_items/4/5/45853_RAW_AUDIO_-_mic_00000008_000_001011.mp3
get juno.mov $B/photojournal/pia/pia25/pia25030/PIA25030.mov
enc() { ffmpeg -v error -y "$@"; }
M="-ac 1 -ar 32000 -c:a libmp3lame -map_metadata -1"

# The rover standing still: only its cooling pump turns.
enc -ss 804 -t 26 -i "$S/drive16.mp3" -af "highpass=f=70:p=2,highpass=f=70:p=2,lowpass=f=9000,loudnorm=I=-24:TP=-3" $M -b:a 56k "$O/pump.mp3"

# Eight knocks of the rover's metal wheels and suspension, 1.5 s each, one after the other.
f=""; n=0
for t in 9.14 5.16 31.52 35.67 68.29 20.30 80.91 9.71; do
  enc -ss $t -t 1.5 -i "$S/drive90.wav" -ac 1 -ar 32000 -af "highpass=f=55:p=2,equalizer=f=779:t=q:w=12:g=-24,afade=t=in:d=0.004,afade=t=out:st=0.7:d=0.8:curve=qsin" "$S/k$n.wav"
  p=$(ffmpeg -i "$S/k$n.wav" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(.*\) dB/\1/p')
  enc -i "$S/k$n.wav" -af "volume=$(echo "-4 - ($p)" | bc -l)dB,apad=whole_dur=1.5" "$S/n$n.wav"
  f="$f -i $S/n$n.wav"; n=$((n+1))
done
enc $f -filter_complex "concat=n=8:v=0:a=1" $M -b:a 72k "$O/knocks.mp3"

# The same suspension under load.
enc -ss 34.5 -t 16 -i "$S/drive90.wav" -af "highpass=f=45:p=2,equalizer=f=779:t=q:w=12:g=-20,acompressor=threshold=-24dB:ratio=4:attack=5:release=120,loudnorm=I=-22:TP=-3" $M -b:a 64k "$O/strain.mp3"

# Radio emissions near Ganymede, shifted to hearing by Juno's team.
enc -ss 4 -t 18 -i "$S/juno.mov" -vn -af "highpass=f=250:p=2,lowpass=f=3200:p=2,loudnorm=I=-26:TP=-3" $M -b:a 48k "$O/juno.mp3"
ls -la "$O"
