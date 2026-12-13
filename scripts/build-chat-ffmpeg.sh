#!/bin/sh
# Run inside the FFmpeg tree alongside the extracted LAME sources with Xcode command line tools.
set -eu
export PATH=/usr/bin:/bin
export MACOSX_DEPLOYMENT_TARGET=12.0
# Only the static encoder library is needed. The decoder and command line
# front end are supplied by FFmpeg. Keep the installation in this build tree.
prefix="$PWD/lame-build"
(
  cd ../lame-3.100
  ./configure --disable-shared --enable-static --disable-decoder --disable-frontend \
    --disable-dependency-tracking --prefix="$prefix"
  make -j6
  make install
)
./configure --disable-autodetect --disable-network --disable-debug --disable-doc \
  --disable-avdevice --disable-ffplay --disable-everything --disable-gpl --disable-nonfree \
  --enable-ffmpeg --enable-ffprobe --enable-audiotoolbox --enable-videotoolbox --enable-zlib \
  --enable-libmp3lame --extra-cflags=-I./lame-build/include --extra-ldflags=-L./lame-build/lib \
  --enable-protocol=file,pipe \
  --enable-demuxer=wav,mp3,mov,aac,flac,ogg,aiff,matroska,image2,image2pipe,rawvideo,pcm_s16le,pcm_f32le \
  --enable-muxer=wav,mp3,mp4,mov,ipod,adts,flac,aiff,image2,image2pipe,rawvideo,pcm_s16le,pcm_f32le,null \
  --enable-decoder=pcm_*,mp3,mp3float,aac,alac,flac,vorbis,opus,h264,hevc,vp8,vp9,png,mjpeg,rawvideo \
  --enable-encoder=pcm_*,libmp3lame,aac,alac,flac,h264_videotoolbox,png,mjpeg,rawvideo,wrapped_avframe \
  --enable-parser=aac,mpegaudio,flac,opus,h264,hevc,vp8,vp9,png,mjpeg \
  --enable-bsf=aac_adtstoasc,extract_extradata \
  --enable-filter='a*,*fade,*trim,*setpts,*format,concat,volume,volumedetect,silence*,loudnorm,dynaudnorm,pan,channelsplit,channelmap,highpass,lowpass,equalizer,compand,sine,showwavespic,scale,crop,pad,overlay,fps,setsar,split,color,transpose,null,reverse,loop,tpad'
make -j6 ffmpeg ffprobe
