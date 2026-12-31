# CrossPoint WASM demo build.
#
# Re-targets the native SDL simulator (platformio.local.ini `env:simulator`)
# to Emscripten: same firmware sources, same simulator shims, one baked-in
# EPUB, boots straight into the reader. See wasm/README.md.
#
# Configure with the Emscripten toolchain, e.g. via wasm/build.sh or:
#   emcmake cmake -S wasm -B wasm/build -DCMAKE_BUILD_TYPE=Release \
#       -DCROSSPOINT_WASM_EPUB=/path/to/book.epub \
#       -DCROSSPOINT_SIMULATOR_DIR=/path/to/crosspoint-simulator
cmake_minimum_required(VERSION 3.16)
project(crosspoint_wasm C CXX)

if(NOT EMSCRIPTEN)
  message(FATAL_ERROR "This build needs the Emscripten toolchain: "
    "emcmake cmake -S wasm -B wasm/build ... (see wasm/README.md)")
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)

get_filename_component(CP_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/.." ABSOLUTE)

set(CROSSPOINT_SIMULATOR_DIR "${CP_ROOT}/../crosspoint-simulator"
    CACHE PATH "Path to the crosspoint-simulator checkout")
if(NOT EXISTS "${CROSSPOINT_SIMULATOR_DIR}/src/HalDisplay.cpp")
  message(FATAL_ERROR "Simulator shims not found at ${CROSSPOINT_SIMULATOR_DIR}. "
    "Clone https://github.com/crosspoint-reader/crosspoint-simulator there or "
    "pass -DCROSSPOINT_SIMULATOR_DIR=<path>.")
endif()
set(SIM_SRC "${CROSSPOINT_SIMULATOR_DIR}/src")

# The simulator's HalDisplay.h predates three things the firmware now needs
# (UI_SCALE, setGlassFrame(), the gray/scale macros); a pristine clone fails
# to compile. Until that lands upstream there, apply the compatibility patch
# to the sibling checkout when any marker is missing. All three are checked
# (not just UI_SCALE) so a partially-updated upstream header fails here with
# a clear message instead of at a later call site.
function(haldisplay_markers_present out)
  file(READ "${SIM_SRC}/HalDisplay.h" _h)
  set(_ok TRUE)
  foreach(_m UI_SCALE setGlassFrame CROSSPOINT_GRAY_UI)
    if(NOT _h MATCHES "${_m}")
      set(_ok FALSE)
    endif()
  endforeach()
  set(${out} ${_ok} PARENT_SCOPE)
endfunction()
haldisplay_markers_present(_hal_ok)
if(_hal_ok)
  message(STATUS "Simulator HalDisplay.h: compatibility markers present")
else()
  message(STATUS "Simulator HalDisplay.h: compatibility markers MISSING, applying patch")
  find_program(GIT_EXE git)
  if(NOT GIT_EXE)
    message(FATAL_ERROR "${SIM_SRC}/HalDisplay.h is missing compatibility "
      "markers (UI_SCALE/setGlassFrame/CROSSPOINT_GRAY_UI) and git was not "
      "found to apply wasm/patches/simulator-haldisplay.patch: install git "
      "or apply that patch to the simulator checkout manually.")
  endif()
  execute_process(
    COMMAND "${GIT_EXE}" -C "${CROSSPOINT_SIMULATOR_DIR}" apply
            "${CMAKE_CURRENT_SOURCE_DIR}/patches/simulator-haldisplay.patch"
    RESULT_VARIABLE _patch_rc OUTPUT_VARIABLE _patch_out ERROR_VARIABLE _patch_err)
  if(NOT _patch_rc EQUAL 0)
    message(FATAL_ERROR "Applying patches/simulator-haldisplay.patch to "
      "${CROSSPOINT_SIMULATOR_DIR} failed (${_patch_err}). Apply it manually "
      "with: git -C ${CROSSPOINT_SIMULATOR_DIR} apply "
      "${CMAKE_CURRENT_SOURCE_DIR}/patches/simulator-haldisplay.patch")
  endif()
  haldisplay_markers_present(_hal_ok)
  if(NOT _hal_ok)
    message(FATAL_ERROR "HalDisplay.h still missing compatibility markers after patching")
  endif()
  message(STATUS "Simulator HalDisplay.h: compatibility patch applied")
endif()
find_program(GIT_EXE git)
if(GIT_EXE)
  execute_process(
    COMMAND "${GIT_EXE}" -C "${CROSSPOINT_SIMULATOR_DIR}" rev-parse --short HEAD
    OUTPUT_VARIABLE _sim_rev OUTPUT_STRIP_TRAILING_WHITESPACE ERROR_QUIET)
  if(_sim_rev)
    message(STATUS "Simulator checkout: ${_sim_rev} (${CROSSPOINT_SIMULATOR_DIR})")
  endif()
endif()

# --- the baked-in book -------------------------------------------------------
if(NOT CROSSPOINT_WASM_EPUB)
  if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/book.epub")
    set(CROSSPOINT_WASM_EPUB "${CMAKE_CURRENT_SOURCE_DIR}/book.epub")
  else()
    file(GLOB _fs_books "${CP_ROOT}/fs_/books/*.epub")
    list(SORT _fs_books)
    if(_fs_books)
      list(GET _fs_books 0 CROSSPOINT_WASM_EPUB)
    endif()
  endif()
endif()
if(NOT CROSSPOINT_WASM_EPUB OR NOT EXISTS "${CROSSPOINT_WASM_EPUB}")
  message(FATAL_ERROR "No EPUB to bake in. Put one at wasm/book.epub, under "
    "fs_/books/, or pass -DCROSSPOINT_WASM_EPUB=/path/to/book.epub")
endif()
message(STATUS "WASM epub: ${CROSSPOINT_WASM_EPUB}")

# Seed state: main.cpp boots into the reader when openEpubPath is set and
# lastSleepFromReader is true (src/main.cpp boot routing).
set(SEED_DIR "${CMAKE_BINARY_DIR}/fs_seed")
# Only the load-bearing keys: the loader defaults the rest
# (src/CrossPointState.cpp fromJson).
file(WRITE "${SEED_DIR}/.crosspoint/state.json"
  "{\"openEpubPath\":\"/books/book.epub\",\"readerActivityLoadCount\":0,"
  "\"lastSleepFromReader\":true,\"showBootScreen\":false}\n")

# --- code generation (mirrors the PlatformIO pre-scripts) --------------------
# Runs at build time (like the PlatformIO pre-scripts), writing the same
# gitignored generated files into the source tree. Inputs are globbed with
# CONFIGURE_DEPENDS so new translation/asset files re-trigger configure.
find_package(Python3 REQUIRED COMPONENTS Interpreter)
file(GLOB _i18n_yamls CONFIGURE_DEPENDS "${CP_ROOT}/lib/I18n/translations/*.yaml")
file(GLOB_RECURSE _html_inputs CONFIGURE_DEPENDS
  "${CP_ROOT}/src/*.html" "${CP_ROOT}/src/*.js" "${CP_ROOT}/src/*.css"
  "${CP_ROOT}/src/*.svg")
set(GEN_STAMP "${CMAKE_BINARY_DIR}/generated_sources.stamp")
add_custom_command(
  OUTPUT "${GEN_STAMP}" "${CP_ROOT}/lib/I18n/I18nStrings.cpp"
         "${CP_ROOT}/lib/I18n/I18nStrings.h" "${CP_ROOT}/lib/I18n/I18nKeys.h"
  COMMAND "${Python3_EXECUTABLE}" "${CP_ROOT}/scripts/gen_i18n.py"
          "${CP_ROOT}/lib/I18n/translations" "${CP_ROOT}/lib/I18n"
          --builtin-langs en
  COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/run_build_html.py"
          "${CP_ROOT}"
  COMMAND "${CMAKE_COMMAND}" -E touch "${GEN_STAMP}"
  WORKING_DIRECTORY "${CP_ROOT}"
  DEPENDS "${CP_ROOT}/scripts/gen_i18n.py" "${CP_ROOT}/scripts/build_html.py"
          ${_i18n_yamls} ${_html_inputs}
  COMMENT "Generating i18n strings and web UI headers")
add_custom_target(generate_sources DEPENDS "${GEN_STAMP}")

set(FONT_GEN_DIR "${CMAKE_BINARY_DIR}/generated_fonts")
add_custom_command(
  OUTPUT "${FONT_GEN_DIR}/BuiltinFontsShared.generated.h"
  COMMAND "${Python3_EXECUTABLE}" "${CP_ROOT}/lib/EpdFont/scripts/share_builtin_tables.py"
          "${CP_ROOT}/lib/EpdFont/builtinFonts" "${FONT_GEN_DIR}"
  DEPENDS "${CP_ROOT}/lib/EpdFont/builtinFonts/all.h"
  COMMENT "Sharing built-in font tables")

# --- external deps (pinned like platformio.local.ini) ------------------------
function(fetch_dep name url topdir)
  set(_dir "${CMAKE_BINARY_DIR}/_deps/${name}")
  if(NOT EXISTS "${_dir}/${topdir}")
    file(MAKE_DIRECTORY "${_dir}")
    file(DOWNLOAD "${url}" "${_dir}/src.tar.gz" STATUS _st)
    list(GET _st 0 _code)
    if(NOT _code EQUAL 0)
      message(FATAL_ERROR "download ${name} failed: ${_st}")
    endif()
    file(ARCHIVE_EXTRACT INPUT "${_dir}/src.tar.gz" DESTINATION "${_dir}")
  endif()
  set(${name}_SOURCE_DIR "${_dir}/${topdir}" PARENT_SCOPE)
endfunction()

fetch_dep(ArduinoJson
  "https://github.com/bblanchon/ArduinoJson/archive/refs/tags/v7.4.2.tar.gz"
  "ArduinoJson-7.4.2")
fetch_dep(AnimatedGIF
  "https://github.com/bitbank2/AnimatedGIF/archive/d01888f0255fd0781fc2b8600b9111b14c999584.tar.gz"
  "AnimatedGIF-d01888f0255fd0781fc2b8600b9111b14c999584")

# --- sources -----------------------------------------------------------------
# Firmware src/, minus the env:simulator exclusions (platformio.local.ini).
file(GLOB_RECURSE FW_SOURCES
  "${CP_ROOT}/src/*.cpp" "${CP_ROOT}/src/*.c")
list(FILTER FW_SOURCES EXCLUDE REGEX
  "/(FirmwareFlasher|OtaBootSwitch|OtaUpdater)\\.cpp$")
list(FILTER FW_SOURCES EXCLUDE REGEX
  "/platform/(skip_efuse_blk_check\\.c|S31NimbleMemory\\.cpp|S31StackWatchpoint\\.cpp)$")

# Local libs (lib/hal is excluded in the simulator env; test dirs excluded).
set(LIB_SOURCES "")
file(GLOB _lib_dirs RELATIVE "${CP_ROOT}/lib" "${CP_ROOT}/lib/*")
foreach(_lib IN LISTS _lib_dirs)
  if(_lib STREQUAL "hal" OR _lib STREQUAL "README")
    continue()
  endif()
  file(GLOB_RECURSE _srcs
    "${CP_ROOT}/lib/${_lib}/*.cpp" "${CP_ROOT}/lib/${_lib}/*.c")
  list(FILTER _srcs EXCLUDE REGEX "/test/")
  list(APPEND LIB_SOURCES ${_srcs})
endforeach()
# The simulator swaps the device content-protection binding for its host
# stub (skip_device_content_protection.py); do the same here.
list(FILTER LIB_SOURCES EXCLUDE REGEX "/lib/Epub/ContentProtection\\.cpp$")
# expat and miniz have their own src filters in library.json.
list(FILTER LIB_SOURCES EXCLUDE REGEX "/lib/expat/")
list(APPEND LIB_SOURCES
  "${CP_ROOT}/lib/expat/xmlparse.c"
  "${CP_ROOT}/lib/expat/xmlrole.c"
  "${CP_ROOT}/lib/expat/xmltok.c")
list(FILTER LIB_SOURCES EXCLUDE REGEX "/lib/miniz/")
list(APPEND LIB_SOURCES
  "${CP_ROOT}/lib/miniz/src/InflateStream.cpp"
  "${CP_ROOT}/lib/miniz/src/miniz_impl.c")

# FreeInk SDK libs used by env:simulator (SecureNet stays the simulator shim).
set(SDK "${CP_ROOT}/freeink-sdk/libs")
file(GLOB SDK_SOURCES
  "${SDK}/network/JsonSax/src/*.cpp"
  "${SDK}/network/Opds/src/*.cpp"
  "${SDK}/network/CatalogList/src/*.cpp"
  "${SDK}/ui/FreeInkUI/src/*.cpp"
  "${SDK}/font/FreeInkFont/src/*.cpp"
  "${SDK}/font/FreeInkFont/src/*.c"
  "${SDK}/font/FreeInkFont/src/freetype/*.c")

# Simulator shims, minus its main (wasm_main.cpp replaces it) and its
# HalGPIO (wasm/shims/HalGPIO.cpp adds the JS bridge on top of a copy).
file(GLOB SIM_SOURCES "${SIM_SRC}/*.cpp")
list(FILTER SIM_SOURCES EXCLUDE REGEX "/(simulator_main|HalGPIO)\\.cpp$")

# I18nStrings.cpp is generated by the command above (it may not exist yet on
# a clean checkout, where the lib glob could not see it).
list(APPEND LIB_SOURCES "${CP_ROOT}/lib/I18n/I18nStrings.cpp")
list(REMOVE_DUPLICATES LIB_SOURCES)

add_executable(crosspoint
  "${FONT_GEN_DIR}/BuiltinFontsShared.generated.h"
  "${CMAKE_CURRENT_SOURCE_DIR}/wasm_main.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/shims/HalGPIO.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/shims/wasm_sha.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/shims/wasm_md5.cpp"
  "${CMAKE_CURRENT_SOURCE_DIR}/shims/wasm_stubs.cpp"
  ${FW_SOURCES}
  ${LIB_SOURCES}
  ${SDK_SOURCES}
  ${SIM_SOURCES}
  "${AnimatedGIF_SOURCE_DIR}/src/AnimatedGIF.cpp")
add_dependencies(crosspoint generate_sources)

# --- includes (order matters: our shims and the simulator's shadow the
# firmware's lib/hal and the Arduino/ESP-IDF headers) -------------------------
set(INCLUDE_DIRS
  "${CMAKE_CURRENT_SOURCE_DIR}/shims"
  "${FONT_GEN_DIR}"
  "${SIM_SRC}"
  "${CP_ROOT}/src"
  "${SDK}/network/JsonSax/include"
  "${SDK}/network/Opds/include"
  "${SDK}/network/CatalogList/include"
  "${SDK}/network/BleKeyboardHost/include"
  "${SDK}/book/ContentProtection/include"
  "${SDK}/ui/FreeInkUI/include"
  "${SDK}/assets/Icons/include"
  "${SDK}/font/FreeInkFont/include"
  "${SDK}/font/FreeInkFont/third_party/stb"
  "${SDK}/font/FreeInkFont/third_party/freetype/include"
  "${ArduinoJson_SOURCE_DIR}/src"
  "${AnimatedGIF_SOURCE_DIR}/src")
foreach(_lib IN LISTS _lib_dirs)
  if(_lib STREQUAL "hal" OR _lib STREQUAL "README")
    continue()
  endif()
  list(APPEND INCLUDE_DIRS "${CP_ROOT}/lib/${_lib}")
  if(EXISTS "${CP_ROOT}/lib/${_lib}/src")
    list(APPEND INCLUDE_DIRS "${CP_ROOT}/lib/${_lib}/src")
  endif()
  if(EXISTS "${CP_ROOT}/lib/${_lib}/include")
    list(APPEND INCLUDE_DIRS "${CP_ROOT}/lib/${_lib}/include")
  endif()
endforeach()
target_include_directories(crosspoint PRIVATE ${INCLUDE_DIRS})

# --- defines: env:simulator's, plus CROSSPOINT_WASM --------------------------
target_compile_definitions(crosspoint PRIVATE
  SIMULATOR=1
  CROSSPOINT_WASM=1
  FREEINK_DEVICE_X4=1
  CROSSPOINT_SIMULATOR_PROJECT_WEBSERVER=1
  CROSSPOINT_VERSION="dev-wasm"
  ENABLE_SERIAL_LOG=1
  LOG_LEVEL=2
  EINK_DISPLAY_SINGLE_BUFFER_MODE=1
  MINIZ_NO_ZLIB_COMPATIBLE_NAMES=1
  XML_GE=0
  XML_CONTEXT_BYTES=1024
  USE_UTF8_LONG_NAMES=1
  PNG_MAX_BUFFERED_PIXELS=16416
  DISABLE_FS_H_WARNING=1
  DESTRUCTOR_CLOSES_FILE=1
  CROSSPOINT_PACKED_BUILTIN_FONTS=1
  ARDUINOJSON_ENABLE_ARDUINO_STRING=1)
target_compile_options(crosspoint PRIVATE
  -Wno-c++11-narrowing -Wno-unused-parameter -Wno-unused-variable
  -sUSE_SDL=2
  # A few SDK TUs use strtol & co. without including <cstdlib> (host libc
  # headers leak it; musl does not). Force-include instead of patching the
  # submodule.
  $<$<COMPILE_LANGUAGE:CXX>:-include>
  $<$<COMPILE_LANGUAGE:CXX>:cstdlib>)

# --- link ---------------------------------------------------------------------
target_link_options(crosspoint PRIVATE
  "-sUSE_SDL=2"
  # The simulator's delay()/sleep_for() must yield to the browser event loop
  # (so SDL keyboard state stays fresh) instead of busy-spinning the tab.
  "-sASYNCIFY=1"
  "-sASYNCIFY_STACK_SIZE=8388608"
  "-sALLOW_MEMORY_GROWTH=1"
  "-sINITIAL_MEMORY=268435456"
  "-sEXIT_RUNTIME=0"
  "-sEXPORTED_FUNCTIONS=_main,_cp_wasm_button,_cp_wasm_tap"
  # Modern Emscripten no longer puts ccall on Module by default; demo.html
  # drives cp_wasm_button through it.
  "-sEXPORTED_RUNTIME_METHODS=ccall"
  "--preload-file=${CROSSPOINT_WASM_EPUB}@/fs_/books/book.epub"
  "--preload-file=${SEED_DIR}/.crosspoint/state.json@/fs_/.crosspoint/state.json")

# The runnable demo is emitted as one flat directory, wasm/build/site:
# index.html (so any static server shows it at the root), cp-interface.js and
# the Emscripten output, whose crosspoint.{wasm,data} siblings follow the
# executable. Emscripten resolves crosspoint.data against the page URL and
# crosspoint.wasm against the script, so these files must stay together.
# Serve or deploy the contents of that directory and nothing else.
set_target_properties(crosspoint PROPERTIES
  RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/site")
configure_file("${CMAKE_CURRENT_SOURCE_DIR}/demo.html"
               "${CMAKE_BINARY_DIR}/site/demo.html" COPYONLY)
configure_file("${CMAKE_CURRENT_SOURCE_DIR}/demo.html"
               "${CMAKE_BINARY_DIR}/site/index.html" COPYONLY)
configure_file("${CMAKE_CURRENT_SOURCE_DIR}/cp-interface.js"
               "${CMAKE_BINARY_DIR}/site/cp-interface.js" COPYONLY)
