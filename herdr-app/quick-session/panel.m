// A small panel that opens at the mouse pointer on Option + Space, over whichever app is in use,
// and starts a Claude Code session in Herdr with what is typed. Under the prompt, each choice has a
// place of its own with its key next to it, so changing one moves nothing else.
// A key in Herdr opens the same panel in the middle of its window.
// It is drawn on dark glass that blurs what is behind it.
//   quick-session <command> [args...]        the command that runs cli.ts
//   quick-session --open <machine> <folder>  opens the running panel on the folder's repository, for a key in Herdr
// The hotkey is RegisterEventHotKey: it sees every keyboard and needs no privacy permission.
#import <Carbon/Carbon.h>
#import <Cocoa/Cocoa.h>

static const CGFloat kWidth = 800, kPad = 28, kEdge = 16, kRadius = 22, kShade = 64, kMinText = 66, kMaxText = 220, kChoice = 40, kStrip = 38, kFind = 46, kList = 12, kRow = 36, kShelf = 68, kSkill = 260;
static const NSInteger kRows = 7;
// Where the running panel listens for --open.
#define PORT CFSTR("dev.708u.quick-session")
// The height with a few lines of prompt, a row of files and the repositories shown.
static const CGFloat kRoom = 640;

static NSColor *rgb(int hex) {
  return [NSColor colorWithSRGBRed:((hex >> 16) & 255) / 255.0 green:((hex >> 8) & 255) / 255.0 blue:(hex & 255) / 255.0 alpha:1];
}
static NSColor *white(CGFloat alpha) {
  return [NSColor colorWithWhite:1 alpha:alpha];
}
// Over the glass, dark enough to read the text on when a white window is behind it.
#define TINT [NSColor colorWithWhite:0 alpha:0.35]
#define STRIP [NSColor colorWithWhite:0 alpha:0.22]
#define SOLID rgb(0x232326)
#define TEXT rgb(0xf5f5f7)
#define MUTED rgb(0xc8c8ce)
#define ACCENT rgb(0xffcc66)
#define ERROR rgb(0xff7b72)

static NSBezierPath *rounded(NSRect rect, CGFloat radius) {
  return [NSBezierPath bezierPathWithRoundedRect:rect xRadius:radius yRadius:radius];
}

static NSDictionary *style(NSFont *font, NSColor *color) {
  NSMutableParagraphStyle *line = [NSMutableParagraphStyle new];
  line.lineBreakMode = NSLineBreakByTruncatingTail;
  return @{NSFontAttributeName : font, NSForegroundColorAttributeName : color, NSParagraphStyleAttributeName : line};
}

// A JSON value that may be null, as a string.
static NSString *str(id value) {
  return [value isKindOfClass:NSString.class] ? value : @"";
}

@interface Panel : NSPanel
@property(copy) BOOL (^onKey)(NSEvent *);
@property(copy) void (^onModifiers)(NSEventModifierFlags flags);
@end

@implementation Panel
// A borderless window refuses the keyboard unless it says otherwise.
- (BOOL)canBecomeKeyWindow {
  return YES;
}
- (BOOL)performKeyEquivalent:(NSEvent *)event {
  return (self.onKey && self.onKey(event)) || [super performKeyEquivalent:event];
}
- (void)sendEvent:(NSEvent *)event {
  if (event.type == NSEventTypeFlagsChanged && self.onModifiers) self.onModifiers(event.modifierFlags);
  [super sendEvent:event];
}
@end

// The panel's shadow. The one macOS draws comes with a light line around dark windows.
@interface Shade : NSView
@end

@implementation Shade
- (void)drawRect:(NSRect)rect {
  (void)rect;
  NSBezierPath *shape = rounded(NSInsetRect(self.bounds, kShade, kShade), kRadius);
  // Only around the panel: its glass would show what is drawn behind it.
  NSBezierPath *around = [NSBezierPath bezierPathWithRect:self.bounds];
  [around appendBezierPath:shape];
  around.windingRule = NSWindingRuleEvenOdd;
  [around addClip];
  NSShadow *shadow = [NSShadow new];
  shadow.shadowOffset = NSMakeSize(0, -12);
  shadow.shadowBlurRadius = 40;
  shadow.shadowColor = [NSColor colorWithWhite:0 alpha:0.5];
  [shadow set];
  [NSColor.blackColor setFill];
  [shape fill];
}
@end

// The whole panel takes what is dropped on it.
@interface Back : NSView
@property(copy) BOOL (^onDrop)(NSPasteboard *);
@property(nonatomic) BOOL aimed;
// Whether there is no glass to see through.
@property BOOL plain;
// The band behind the hints.
@property NSRect strip;
@end

@implementation Back
- (BOOL)isFlipped {
  return YES;
}
- (void)drawRect:(NSRect)rect {
  (void)rect;
  NSBezierPath *shape = rounded(self.bounds, kRadius);
  [(self.plain ? SOLID : TINT) setFill];
  [shape fill];
  [NSGraphicsContext saveGraphicsState];
  [shape addClip];
  [STRIP setFill];
  NSRectFillUsingOperation(self.strip, NSCompositingOperationSourceOver);
  [NSGraphicsContext restoreGraphicsState];
  if (!self.aimed) return;
  NSBezierPath *edge = rounded(NSInsetRect(self.bounds, 1, 1), kRadius - 1);
  edge.lineWidth = 2;
  [ACCENT setStroke];
  [edge stroke];
}
- (void)setAimed:(BOOL)aimed {
  _aimed = aimed;
  self.needsDisplay = YES;
}
- (NSDragOperation)draggingEntered:(id<NSDraggingInfo>)sender {
  self.aimed = YES;
  return sender.draggingSourceOperationMask & NSDragOperationCopy;
}
- (void)draggingExited:(id<NSDraggingInfo>)sender {
  (void)sender;
  self.aimed = NO;
}
- (void)draggingEnded:(id<NSDraggingInfo>)sender {
  (void)sender;
  self.aimed = NO;
}
- (BOOL)performDragOperation:(id<NSDraggingInfo>)sender {
  return self.onDrop && self.onDrop(sender.draggingPasteboard);
}
@end

@interface PromptView : NSTextView
@property(copy) NSString *placeholder;
@property(copy) void (^onCompose)(void);
@end

@implementation PromptView
- (void)drawRect:(NSRect)rect {
  [super drawRect:rect];
  if (self.string.length > 0 || self.hasMarkedText) return;
  [self.placeholder drawAtPoint:NSMakePoint(self.textContainer.lineFragmentPadding, 0) withAttributes:style(self.font, MUTED)];
}
// Handled here because an input method can pass the command on later, when the modifiers of the
// key press can no longer be read from the current event.
- (void)keyDown:(NSEvent *)event {
  BOOL enter = event.keyCode == kVK_Return || event.keyCode == kVK_ANSI_KeypadEnter;
  if (enter && (event.modifierFlags & NSEventModifierFlagShift) && !self.hasMarkedText) return [self insertNewlineIgnoringFieldEditor:nil];
  [super keyDown:event];
}
// Leaves drops to the panel behind it. A text view would type the path of a dropped file.
- (void)updateDragTypeRegistration {
  [self unregisterDraggedTypes];
}
// The placeholder has to go as soon as an input method starts composing.
- (void)setMarkedText:(id)text selectedRange:(NSRange)selected replacementRange:(NSRange)replaced {
  [super setMarkedText:text selectedRange:selected replacementRange:replaced];
  self.needsDisplay = YES;
  // Text that is still being composed is not reported as a change, but it can fill the line too.
  if (self.onCompose) self.onCompose();
  [self.inputContext invalidateCharacterCoordinates];
}
@end

// A file that goes with the prompt: a thumbnail, or an icon and a name, with a button that takes it out.
@interface Preview : NSView
@property(copy) NSString *path, *name;
// Written by the panel, so it is removed after use.
@property BOOL temporary, isPicture, hovered;
@property NSImage *picture;
@property(copy) void (^onRemove)(void);
@end

@implementation Preview
- (instancetype)initWithPath:(NSString *)path name:(NSString *)name temporary:(BOOL)temporary {
  self = [super initWithFrame:NSZeroRect];
  self.path = path;
  self.name = name;
  self.temporary = temporary;
  NSImage *content = [[NSImage alloc] initWithContentsOfFile:path];
  self.isPicture = content.valid && content.size.width > 0 && content.size.height > 0;
  self.picture = self.isPicture ? content : [NSWorkspace.sharedWorkspace iconForFile:path];
  self.toolTip = name;
  return self;
}
- (BOOL)isFlipped {
  return YES;
}
- (BOOL)mouseDownCanMoveWindow {
  return NO;
}
- (CGFloat)width {
  return self.isPicture ? kShelf : 200;
}
- (NSRect)button {
  return NSMakeRect(NSWidth(self.bounds) - 26, 6, 20, 20);
}
- (void)drawRect:(NSRect)rect {
  (void)rect;
  NSBezierPath *shape = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.bounds, 0.5, 0.5) xRadius:12 yRadius:12];
  [white(0.1) setFill];
  [shape fill];
  if (self.isPicture) {
    // The middle of the picture fills the square.
    NSSize size = self.picture.size;
    CGFloat side = MIN(size.width, size.height);
    [NSGraphicsContext saveGraphicsState];
    [shape addClip];
    [self.picture drawInRect:self.bounds fromRect:NSMakeRect((size.width - side) / 2, (size.height - side) / 2, side, side) operation:NSCompositingOperationSourceOver fraction:1 respectFlipped:YES hints:@{NSImageHintInterpolation : @(NSImageInterpolationHigh)}];
    [NSGraphicsContext restoreGraphicsState];
  } else {
    [self.picture drawInRect:NSMakeRect(12, (kShelf - 32) / 2, 32, 32) fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1 respectFlipped:YES hints:nil];
    [self.name drawInRect:NSMakeRect(54, (kShelf - 18) / 2, NSWidth(self.bounds) - 84, 18) withAttributes:style([NSFont systemFontOfSize:13], TEXT)];
  }
  [white(0.14) setStroke];
  [shape stroke];
  NSRect button = self.button;
  [(self.hovered ? ERROR : SOLID) setFill];
  [[NSBezierPath bezierPathWithOvalInRect:button] fill];
  // Dark pictures would swallow the button without an edge.
  [MUTED setStroke];
  [[NSBezierPath bezierPathWithOvalInRect:button] stroke];
  NSBezierPath *cross = [NSBezierPath bezierPath];
  NSRect arms = NSInsetRect(button, 6.5, 6.5);
  [cross moveToPoint:NSMakePoint(NSMinX(arms), NSMinY(arms))];
  [cross lineToPoint:NSMakePoint(NSMaxX(arms), NSMaxY(arms))];
  [cross moveToPoint:NSMakePoint(NSMaxX(arms), NSMinY(arms))];
  [cross lineToPoint:NSMakePoint(NSMinX(arms), NSMaxY(arms))];
  cross.lineWidth = 1.5;
  cross.lineCapStyle = NSLineCapStyleRound;
  [(self.hovered ? SOLID : NSColor.whiteColor) setStroke];
  [cross stroke];
}
- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea *area in self.trackingAreas) [self removeTrackingArea:area];
  [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:self.button options:NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways owner:self userInfo:nil]];
}
- (void)mouseEntered:(NSEvent *)event {
  (void)event;
  self.hovered = YES;
  self.needsDisplay = YES;
}
- (void)mouseExited:(NSEvent *)event {
  (void)event;
  self.hovered = NO;
  self.needsDisplay = YES;
}
- (void)mouseDown:(NSEvent *)event {
  // A little more than the drawn button, so it is easy to hit.
  if (NSPointInRect([self convertPoint:event.locationInWindow fromView:nil], NSInsetRect(self.button, -4, -4))) [self accessibilityPerformPress];
}
- (BOOL)isAccessibilityElement {
  return YES;
}
- (NSAccessibilityRole)accessibilityRole {
  return NSAccessibilityButtonRole;
}
- (NSString *)accessibilityLabel {
  return [NSString stringWithFormat:@"%@ を外す", self.name];
}
- (BOOL)accessibilityPerformPress {
  if (self.onRemove) self.onRemove();
  return YES;
}
@end

// A choice or an action with its key next to it. It keeps the frame it is given, whatever its text.
@interface Word : NSView
@property(nonatomic, copy) NSString *text, *key;
@property(nonatomic) NSColor *color, *keyColor, *fill;
@property(nonatomic) BOOL round;
@property(copy) void (^action)(void);
@property BOOL hovered;
@end

@implementation Word
- (BOOL)isFlipped {
  return YES;
}
- (void)drawRect:(NSRect)rect {
  (void)rect;
  NSBezierPath *shape = rounded(self.bounds, self.round ? NSHeight(self.bounds) / 2 : 10);
  if (self.fill) {
    [self.fill setFill];
    [shape fill];
  }
  if (self.hovered) {
    [white(0.1) setFill];
    [shape fill];
  }
  NSDictionary *name = style([NSFont systemFontOfSize:14 weight:NSFontWeightSemibold], self.color), *aside = style([NSFont systemFontOfSize:12], self.keyColor);
  NSSize text = [self.text sizeWithAttributes:name], key = [self.key sizeWithAttributes:aside];
  CGFloat after = self.key.length ? 8 + ceil(key.width) : 0, side = self.round ? 4 : 12, room = NSWidth(self.bounds) - 2 * side;
  CGFloat used = MIN(ceil(text.width), room - after), left = self.round ? (NSWidth(self.bounds) - used - after) / 2 : side;
  [self.text drawInRect:NSMakeRect(left, (NSHeight(self.bounds) - text.height) / 2, used, text.height) withAttributes:name];
  [self.key drawAtPoint:NSMakePoint(left + used + 8, (NSHeight(self.bounds) - key.height) / 2) withAttributes:aside];
}
- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea *area in self.trackingAreas) [self removeTrackingArea:area];
  [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:self.bounds options:NSTrackingMouseEnteredAndExited | NSTrackingActiveAlways owner:self userInfo:nil]];
}
- (void)mouseEntered:(NSEvent *)event {
  (void)event;
  self.hovered = YES;
  self.needsDisplay = YES;
}
- (void)mouseExited:(NSEvent *)event {
  (void)event;
  self.hovered = NO;
  self.needsDisplay = YES;
}
- (void)mouseDown:(NSEvent *)event {
  (void)event;
  if (self.action) self.action();
}
- (BOOL)isAccessibilityElement {
  return YES;
}
- (NSAccessibilityRole)accessibilityRole {
  return self.action ? NSAccessibilityButtonRole : NSAccessibilityStaticTextRole;
}
- (NSString *)accessibilityLabel {
  return self.text;
}
- (BOOL)accessibilityPerformPress {
  if (self.action) self.action();
  return self.action != nil;
}
@end

// The repositories that match the search or the skills that match the slash word, kRows at a time.
@interface List : NSView
@property(nonatomic) NSArray<NSDictionary *> *rows;
// Shown while there are no rows.
@property(copy) NSString *empty;
@property(nonatomic) NSInteger at;
@property NSInteger top;
@property CGFloat wheel;
@property(copy) void (^onMove)(void), (^onPick)(void);
@end

@implementation List
- (BOOL)isFlipped {
  return YES;
}
- (void)setAt:(NSInteger)at {
  _at = MAX(0, MIN(at, (NSInteger)self.rows.count - 1));
  self.top = MAX(MIN(self.top, _at), _at - kRows + 1);
  self.needsDisplay = YES;
  if (self.onMove) self.onMove();
}
- (void)drawRect:(NSRect)rect {
  (void)rect;
  NSFont *font = [NSFont systemFontOfSize:14];
  if (self.rows.count == 0) return [self.empty drawAtPoint:NSMakePoint(16, 9) withAttributes:style(font, MUTED)];
  for (NSInteger i = self.top; i < MIN(self.top + kRows, (NSInteger)self.rows.count); i++) {
    NSRect row = NSMakeRect(0, (i - self.top) * kRow, NSWidth(self.bounds), kRow);
    if (i == self.at) {
      [ACCENT setFill];
      [rounded(row, 10) fill];
    }
    NSDictionary *name = style(font, i == self.at ? SOLID : TEXT), *aside = style(font, i == self.at ? [SOLID colorWithAlphaComponent:0.8] : MUTED);
    NSString *description = self.rows[i][@"description"];
    if (description) {
      NSString *skill = [@"/" stringByAppendingString:self.rows[i][@"name"]];
      // The descriptions line up, except next to a name that is too long for its column.
      CGFloat left = MAX(kSkill, 16 + ceil([skill sizeWithAttributes:name].width) + 16);
      [skill drawAtPoint:NSMakePoint(16, NSMinY(row) + 9) withAttributes:name];
      [description drawInRect:NSMakeRect(left, NSMinY(row) + 9, NSWidth(row) - left - 16, 20) withAttributes:aside];
      continue;
    }
    NSArray<NSString *> *parts = [self.rows[i][@"name"] componentsSeparatedByString:@"/"];
    NSString *owner = parts.count > 1 ? parts[parts.count - 2] : @"";
    CGFloat side = ceil([owner sizeWithAttributes:aside].width);
    [owner drawAtPoint:NSMakePoint(NSMaxX(row) - 16 - side, NSMinY(row) + 9) withAttributes:aside];
    [parts.lastObject drawInRect:NSMakeRect(16, NSMinY(row) + 9, NSWidth(row) - side - 48, 20) withAttributes:name];
  }
}
- (void)updateTrackingAreas {
  [super updateTrackingAreas];
  for (NSTrackingArea *area in self.trackingAreas) [self removeTrackingArea:area];
  [self addTrackingArea:[[NSTrackingArea alloc] initWithRect:self.bounds options:NSTrackingMouseMoved | NSTrackingActiveAlways owner:self userInfo:nil]];
}
- (NSInteger)rowOf:(NSEvent *)event {
  return self.top + (NSInteger)([self convertPoint:event.locationInWindow fromView:nil].y / kRow);
}
- (void)mouseMoved:(NSEvent *)event {
  self.at = MAX(self.top, MIN([self rowOf:event], self.top + kRows - 1));
}
- (void)mouseDown:(NSEvent *)event {
  if ([self rowOf:event] >= (NSInteger)self.rows.count) return;
  self.at = [self rowOf:event];
  if (self.onPick) self.onPick();
}
- (void)scrollWheel:(NSEvent *)event {
  self.wheel -= event.hasPreciseScrollingDeltas ? event.scrollingDeltaY : event.scrollingDeltaY * kRow;
  NSInteger rows = (NSInteger)(self.wheel / kRow);
  if (rows == 0) return;
  self.wheel -= rows * kRow;
  self.top = MAX(0, MIN(self.top + rows, (NSInteger)self.rows.count - kRows));
  self.at = MAX(self.top, MIN(self.at, self.top + kRows - 1));
}
@end

@interface App : NSObject <NSApplicationDelegate, NSTextViewDelegate, NSTextFieldDelegate, NSWindowDelegate>
@property NSArray<NSString *> *command;
@property Panel *panel;
@property Back *back;
@property NSWindow *shade;
@property NSScrollView *scroll;
@property PromptView *prompt;
@property NSArray<Preview *> *files;
@property Word *machineWord, *repoWord, *agentWord, *startWord;
@property NSArray<Word *> *priorityWords;
@property NSTextField *numbers, *hint, *errorLine, *search;
@property NSImageView *lens;
@property List *list, *skillList;
// Whether the skills are shown, and whether Esc closed them for the slash word that is being typed.
@property BOOL suggesting, dismissed;
@property BOOL searching;
// Whether the modifier is held with which Enter does the other thing.
@property BOOL otherHeld;
// The repository to go back to when the search is left with Esc.
@property NSString *before;
// The machine and folder the panel was opened from in Herdr; nil when the hotkey opened it.
@property NSDictionary *origin;
// The origin whose repository is still being looked up.
@property NSDictionary *locating;

@property NSDictionary *defaults;
@property NSArray<NSDictionary *> *machines;
@property NSArray<NSDictionary *> *placeholders;
// By machine name, "" for this computer.
@property NSMutableDictionary<NSString *, NSArray<NSDictionary *> *> *repos;
// By machine and folder, and without a folder those every folder of the machine has.
@property NSMutableDictionary<NSString *, NSArray<NSDictionary *> *> *skills;
// The folders asked for since the panel opened, and those whose answer is still to come.
@property NSMutableSet<NSString *> *asked, *loading;
// Why the last answer did not come, by the same key.
@property NSMutableDictionary<NSString *, NSString *> *failures;
// The slash word the skills were last matched with.
@property NSString *matched;
@property NSString *machine, *repo;
@property NSInteger priority;
@property BOOL agent;
@end

@implementation App

#pragma mark cli.ts

- (void)run:(NSArray<NSString *> *)arguments input:(NSData *)input done:(void (^)(id json, NSString *error))done {
  NSTask *task = [NSTask new];
  task.executableURL = [NSURL fileURLWithPath:self.command[0]];
  task.arguments = [[self.command subarrayWithRange:NSMakeRange(1, self.command.count - 1)] arrayByAddingObjectsFromArray:arguments];
  NSPipe *in = [NSPipe pipe], *out = [NSPipe pipe], *err = [NSPipe pipe];
  task.standardInput = in;
  task.standardOutput = out;
  task.standardError = err;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    NSError *launch = nil;
    id json = nil;
    NSString *message = nil;
    if ([task launchAndReturnError:&launch]) {
      [in.fileHandleForWriting writeData:input ?: NSData.data error:nil];
      [in.fileHandleForWriting closeAndReturnError:nil];
      NSData *answer = [out.fileHandleForReading readDataToEndOfFile];
      NSData *errors = [err.fileHandleForReading readDataToEndOfFile];
      [task waitUntilExit];
      if (task.terminationStatus == 0) json = [NSJSONSerialization JSONObjectWithData:answer options:0 error:nil];
      message = [[[NSString alloc] initWithData:errors encoding:NSUTF8StringEncoding] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    } else {
      message = launch.localizedDescription;
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      done(json, json ? nil : (message.length ? message : @"cli.ts が失敗した"));
    });
  });
}

// The panel opens with what the last call returned, and the lists are brought up to date behind it.
- (void)refresh {
  [self run:@[ @"state" ] input:nil done:^(NSDictionary *state, NSString *error) {
    if (!state) return [self showError:error];
    BOOL first = self.defaults == nil;
    self.defaults = state[@"defaults"];
    self.machines = state[@"machines"];
    self.placeholders = state[@"placeholders"];
    [self keep:state[@"repos"] of:str(self.defaults[@"machine"])];
    if (first && !self.origin) [self selectDefaults];
    if (state[@"error"] != NSNull.null) [self showError:state[@"error"]];
    [self show];
  }];
}

- (void)loadRepos {
  NSString *machine = self.machine;
  [self run:@[ @"repos", machine ] input:nil done:^(NSArray *list, NSString *error) {
    [self keep:list of:machine];
    if (error && [machine isEqual:self.machine]) [self showError:error];
    [self show];
  }];
}

- (void)keep:(id)list of:(NSString *)machine {
  if (![list isKindOfClass:NSArray.class]) return;
  self.repos[machine] = list;
  // A search that was opened before the list came has nothing to show yet.
  if (self.searching && [machine isEqual:self.machine] && !self.list.rows.count) [self match];
}

// Selects the machine at once and the repository when it is known; a folder outside of every
// repository gets the default one.
- (void)locate:(NSDictionary *)origin {
  self.locating = origin;
  self.machine = str(origin[@"machine"]);
  self.repo = @"";
  [self run:@[ @"origin", self.machine, str(origin[@"folder"]) ] input:nil done:^(NSDictionary *found, NSString *error) {
    // Not after another repository was picked, or the panel was opened anew.
    if (self.locating == origin) {
      self.locating = nil;
      NSString *repo = str(found[@"repo"]).length ? found[@"repo"] : str(self.defaults[@"repo"]);
      if (self.searching) self.before = repo;
      if (!self.searching || !self.list.rows.count) self.repo = repo;
      if (error) [self showError:error];
    }
    [self keep:found[@"repos"] of:str(origin[@"machine"])];
    [self show];
  }];
}

#pragma mark choices

- (void)selectDefaults {
  self.machine = str(self.defaults[@"machine"]);
  self.repo = str(self.defaults[@"repo"]);
  self.priority = [@[ @"P1", @"P2", @"P3" ] indexOfObject:self.defaults[@"priority"] ?: @"P2"];
  self.agent = self.defaults ? [self.defaults[@"agent"] boolValue] : YES;
}

- (NSString *)machineLabel {
  for (NSDictionary *m in self.machines) {
    if ([str(m[@"name"]) isEqual:self.machine]) return m[@"label"];
  }
  return self.machine.length ? self.machine : @"この Mac";
}

- (NSString *)path {
  for (NSDictionary *r in self.repos[self.machine]) {
    if ([r[@"name"] isEqual:self.repo]) return r[@"path"];
  }
  return nil;
}

- (void)nextMachine {
  NSUInteger next = 0;
  for (NSUInteger i = 0; i < self.machines.count; i++) {
    if ([str(self.machines[i][@"name"]) isEqual:self.machine]) next = (i + 1) % self.machines.count;
  }
  if (self.machines.count) self.machine = str(self.machines[next][@"name"]);
  [self showError:nil];
  [self loadRepos];
}

- (void)toggleAgent {
  self.agent = !self.agent;
  [self showError:nil];
}

- (void)choosePriority:(NSInteger)priority {
  self.priority = priority;
  [self show];
}

#pragma mark repository search

// The search has a field of its own; the prompt keeps its text and gets the keyboard back after.
- (void)openSearch:(NSInteger)by {
  self.before = self.repo;
  self.searching = YES;
  self.search.stringValue = @"";
  [self match];
  if (by && self.list.rows.count) self.list.at = (self.list.at + by + (NSInteger)self.list.rows.count) % (NSInteger)self.list.rows.count;
  [self showError:nil];
  [self.panel makeFirstResponder:self.search];
}

- (void)closeSearch:(BOOL)keep {
  if (!keep) self.repo = self.before;
  else if (self.list.rows.count) self.locating = nil;
  self.searching = NO;
  [self showError:nil];
  [self.panel makeFirstResponder:self.prompt];
}

// The column shows the selected repository right away.
- (void)follow {
  if (!self.searching) return;
  self.repo = self.list.rows.count ? self.list.rows[self.list.at][@"name"] : self.before;
  [self show];
}

// Every term has to appear. The exact name comes first, then names that start with the search, then
// names that hold it, then matches on the owner; each group keeps the listed order.
- (void)match {
  NSString *wanted = [self.search.stringValue.lowercaseString stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceCharacterSet];
  NSArray<NSMutableArray *> *groups = @[ [NSMutableArray new], [NSMutableArray new], [NSMutableArray new], [NSMutableArray new] ];
  NSInteger current = 0;
  for (NSDictionary *r in self.repos[self.machine]) {
    NSString *name = [r[@"name"] lowercaseString];
    BOOL all = YES;
    for (NSString *term in [wanted componentsSeparatedByString:@" "]) all = all && (term.length == 0 || [name containsString:term]);
    if (!all) continue;
    if (!wanted.length && [r[@"name"] isEqual:self.repo]) current = groups[0].count;
    NSString *own = name.lastPathComponent;
    [groups[!wanted.length || [own isEqual:wanted] ? 0 : [own hasPrefix:wanted] ? 1 : [own containsString:wanted] ? 2 : 3] addObject:r];
  }
  NSMutableArray *rows = [NSMutableArray new];
  for (NSArray *group in groups) [rows addObjectsFromArray:group];
  self.list.rows = rows;
  // The current repository shows in the middle, with its neighbors on both sides.
  self.list.top = MAX(0, MIN(current - kRows / 2, (NSInteger)self.list.rows.count - kRows));
  self.list.at = current;
}

- (void)pickRepo {
  if (self.list.rows.count) [self closeSearch:YES];
}

// Whether the insertion point is on the first (up) or the last line of the prompt.
- (BOOL)atEdge:(BOOL)up {
  NSLayoutManager *layout = self.prompt.layoutManager;
  NSString *string = self.prompt.string;
  NSUInteger at = self.prompt.selectedRange.location;
  if (string.length == 0) return YES;
  BOOL below = at == string.length && [string hasSuffix:@"\n"];
  NSRect line = below ? layout.extraLineFragmentRect : [layout lineFragmentRectForGlyphAtIndex:[layout glyphIndexForCharacterAtIndex:MIN(at, string.length - 1)] effectiveRange:NULL];
  return up ? NSMinY(line) < 1 : NSMaxY(line) > NSMaxY([layout usedRectForTextContainer:self.prompt.textContainer]) - 1;
}

- (void)controlTextDidChange:(NSNotification *)notification {
  (void)notification;
  [self match];
}

- (BOOL)control:(NSControl *)control textView:(NSTextView *)view doCommandBySelector:(SEL)selector {
  (void)control;
  (void)view;
  if (selector == @selector(moveDown:)) self.list.at++;
  else if (selector == @selector(moveUp:)) self.list.at--;
  else if (selector == @selector(insertNewline:)) [self pickRepo];
  else if (selector == @selector(cancelOperation:)) [self closeSearch:NO];
  else if (selector == @selector(insertTab:) || selector == @selector(insertBacktab:)) [self closeSearch:YES];
  else return NO;
  return YES;
}

#pragma mark skills

// The word that starts with a slash and ends at the insertion point.
- (NSRange)slashWord {
  NSRange none = NSMakeRange(NSNotFound, 0), at = self.prompt.selectedRange;
  // A shell takes no prompt.
  if (!self.agent || self.searching || at.length || self.prompt.hasMarkedText) return none;
  NSString *string = self.prompt.string;
  NSCharacterSet *space = NSCharacterSet.whitespaceAndNewlineCharacterSet;
  NSUInteger from = at.location;
  while (from > 0 && ![space characterIsMember:[string characterAtIndex:from - 1]]) from--;
  BOOL ends = at.location == string.length || [space characterIsMember:[string characterAtIndex:at.location]];
  if (!ends || from == at.location || [string characterAtIndex:from] != '/') return none;
  return NSMakeRange(from, at.location - from);
}

static NSString *skillKey(NSString *machine, NSString *path) {
  return [NSString stringWithFormat:@"%@\t%@", machine, path];
}

- (BOOL)shown {
  return self.panel.visible;
}

// Brings the skills in line with the prompt and the repository.
- (void)suggest {
  NSRange word = self.slashWord;
  NSString *path = self.path, *key = skillKey(self.machine, path ?: @"");
  self.suggesting = NO;
  if (word.location == NSNotFound) self.dismissed = NO;
  // Claude Code takes seconds to answer, so a folder that was never asked for is asked for before a
  // slash is typed. The search passes over repositories that are not meant.
  if (path && self.shown && self.agent && !self.searching && !self.skills[key]) [self loadSkills:path];
  if (word.location == NSNotFound || !path || self.dismissed) return;
  [self loadSkills:path];
  NSArray<NSDictionary *> *known = self.skills[key] ?: self.skills[skillKey(self.machine, @"")];
  NSString *string = self.prompt.string;
  BOOL first = [[string substringToIndex:word.location] stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length == 0;
  NSString *typed = [string substringWithRange:word].lowercaseString;
  NSArray *rows = [self skillsIn:known for:typed first:first];
  if (![rows isEqual:self.skillList.rows]) {
    // An answer that comes in while the list is open must not put another skill under Enter.
    NSString *selected = [typed isEqual:self.matched] && self.skillList.rows.count ? self.skillList.rows[self.skillList.at][@"name"] : nil;
    NSUInteger at = selected ? [[rows valueForKey:@"name"] indexOfObject:selected] : NSNotFound;
    self.skillList.rows = rows;
    self.skillList.top = 0;
    self.skillList.at = at == NSNotFound ? 0 : at;
  }
  self.matched = typed;
  // It can have failed before the slash, when nobody was waiting for it.
  if (self.failures[key]) self.errorLine.stringValue = self.failures[key];
  self.suggesting = rows.count || (!known && [self.loading containsObject:key]);
}

// The exact name comes first, then a plugin's skill by its own name, then names that start with the
// word, then names that hold it. Later in the prompt a slash is often a path, and Claude Code runs its
// own commands only at the start, so only skills whose name starts with the word are offered there.
- (NSArray<NSDictionary *> *)skillsIn:(NSArray<NSDictionary *> *)known for:(NSString *)word first:(BOOL)first {
  NSString *wanted = [word substringFromIndex:1];
  NSArray<NSMutableArray *> *groups = @[ [NSMutableArray new], [NSMutableArray new], [NSMutableArray new], [NSMutableArray new] ];
  for (NSDictionary *skill in known) {
    NSString *name = [skill[@"name"] lowercaseString], *own = [name componentsSeparatedByString:@":"].lastObject;
    BOOL starts = !wanted.length || [name hasPrefix:wanted] || [own hasPrefix:wanted];
    if (first ? !starts && ![name containsString:wanted] : !starts || [skill[@"builtin"] boolValue]) continue;
    [groups[[name isEqual:wanted] ? 0 : [own isEqual:wanted] ? 1 : starts ? 2 : 3] addObject:skill];
  }
  NSMutableArray *rows = [NSMutableArray new];
  for (NSArray *group in groups) [rows addObjectsFromArray:group];
  return rows;
}

// Asks once each time the panel is open; what was known before shows until the answer comes.
- (void)loadSkills:(NSString *)path {
  NSString *machine = self.machine, *key = skillKey(machine, path);
  if ([self.asked containsObject:key] || [self.loading containsObject:key]) return;
  [self.asked addObject:key];
  [self.loading addObject:key];
  [self run:@[ @"skills", machine, path ] input:nil done:^(NSArray<NSDictionary *> *list, NSString *error) {
    [self.loading removeObject:key];
    self.failures[key] = error;
    if (list && ![list isEqual:self.skills[key]]) {
      self.skills[key] = list;
      self.skills[skillKey(machine, @"")] = [list filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"own == NO"]];
      [self saveSkills];
    }
    [self show];
  }];
}

- (NSURL *)skillsFile {
  NSURL *caches = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
  return [caches URLByAppendingPathComponent:@"dev.708u.quick-session/skills.plist"];
}

// Kept on disk, so the first slash after a restart has its skills too.
- (void)saveSkills {
  NSData *data = [NSPropertyListSerialization dataWithPropertyList:self.skills format:NSPropertyListBinaryFormat_v1_0 options:0 error:nil];
  [NSFileManager.defaultManager createDirectoryAtURL:self.skillsFile.URLByDeletingLastPathComponent withIntermediateDirectories:YES attributes:nil error:nil];
  [data writeToURL:self.skillsFile atomically:YES];
}

- (NSMutableDictionary *)savedSkills {
  NSData *data = [NSData dataWithContentsOfURL:self.skillsFile];
  id saved = data ? [NSPropertyListSerialization propertyListWithData:data options:NSPropertyListImmutable format:NULL error:nil] : nil;
  return [saved isKindOfClass:NSDictionary.class] ? [saved mutableCopy] : [NSMutableDictionary new];
}

- (void)pickSkill {
  NSRange word = self.slashWord;
  if (word.location == NSNotFound || !self.skillList.rows.count) return;
  // The space ends the word, which closes the list, and the arguments can follow.
  [self.prompt insertText:[NSString stringWithFormat:@"/%@ ", self.skillList.rows[self.skillList.at][@"name"]] replacementRange:word];
}

// The keys the skills take from the prompt while they are shown.
- (BOOL)suggestKey:(SEL)selector {
  if (selector == @selector(moveDown:)) {
    self.skillList.at++;
  } else if (selector == @selector(moveUp:)) {
    self.skillList.at--;
  } else if (selector == @selector(insertTab:)) {
    [self pickSkill];
  } else if (selector == @selector(insertNewline:)) {
    // With nothing left to fill in, Enter starts the session.
    NSString *typed = [self.prompt.string substringWithRange:self.slashWord];
    if (!self.skillList.rows.count || [typed isEqual:[@"/" stringByAppendingString:self.skillList.rows[self.skillList.at][@"name"]]]) return NO;
    [self pickSkill];
  } else if (selector == @selector(cancelOperation:)) {
    self.dismissed = YES;
    [self show];
  } else {
    return NO;
  }
  return YES;
}

// Gives the height of the skills, 0 while they are not shown.
- (CGFloat)laySkillsAt:(NSPoint)at width:(CGFloat)width {
  self.skillList.hidden = !self.suggesting;
  if (!self.suggesting) return 0;
  CGFloat height = kRow * MAX(1, MIN(kRows, (NSInteger)self.skillList.rows.count));
  self.skillList.frame = NSMakeRect(at.x, at.y, width, height);
  self.skillList.needsDisplay = YES;
  return height;
}

#pragma mark pasted files

// Puts in the files or the picture the pasteboard holds, and tells whether there was one.
- (BOOL)attach:(NSPasteboard *)board {
  NSArray<NSURL *> *urls = [board readObjectsForClasses:@[ NSURL.class ] options:@{NSPasteboardURLReadingFileURLsOnlyKey : @YES}];
  if (urls.count) {
    for (NSURL *url in urls) {
      NSNumber *file = nil;
      [url getResourceValue:&file forKey:NSURLIsRegularFileKey error:nil];
      if (file.boolValue) [self add:[[Preview alloc] initWithPath:url.path name:url.lastPathComponent temporary:NO]];
      else [self showError:@"フォルダは貼り付けられません。中のファイルを選んでください"];
    }
    return YES;
  }
  NSData *png = [board dataForType:NSPasteboardTypePNG];
  if (!png) {
    NSData *tiff = [board dataForType:NSPasteboardTypeTIFF];
    png = tiff ? [[NSBitmapImageRep imageRepWithData:tiff] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] : nil;
  }
  if (!png) return NO;
  NSString *path = [self.folder stringByAppendingPathComponent:@"image.png"];
  if ([png writeToFile:path atomically:YES]) [self add:[[Preview alloc] initWithPath:path name:@"画像" temporary:YES]];
  else [self showError:@"画像を保存できませんでした"];
  return YES;
}

// A new folder for files that only the panel knows, so that their names never meet.
- (NSString *)folder {
  NSString *folder = [[NSTemporaryDirectory() stringByAppendingPathComponent:@"quick-session"] stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
  [NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions : @0700} error:nil];
  return folder;
}

- (BOOL)paste:(NSPasteboard *)board {
  // Copied cells and formatted text come with a picture of themselves; their text is what is meant.
  BOOL files = [board canReadObjectForClasses:@[ NSURL.class ] options:@{NSPasteboardURLReadingFileURLsOnlyKey : @YES}];
  return (files || ![board availableTypeFromArray:@[ NSPasteboardTypeString ]]) && [self attach:board];
}

- (BOOL)drop:(NSPasteboard *)board {
  if (self.searching) [self closeSearch:YES];
  // The drag started in another app, which has the keyboard now.
  [self focus];
  BOOL files = [board canReadObjectForClasses:@[ NSURL.class ] options:@{NSPasteboardURLReadingFileURLsOnlyKey : @YES}];
  // Some apps write the file only once it is dropped.
  NSArray<NSFilePromiseReceiver *> *promises = files ? nil : [board readObjectsForClasses:@[ NSFilePromiseReceiver.class ] options:nil];
  for (NSFilePromiseReceiver *promise in promises) {
    [promise receivePromisedFilesAtDestination:[NSURL fileURLWithPath:self.folder] options:@{} operationQueue:NSOperationQueue.mainQueue reader:^(NSURL *url, NSError *error) {
      if (error) [self showError:@"ファイルを受け取れませんでした"];
      else [self add:[[Preview alloc] initWithPath:url.path name:url.lastPathComponent temporary:YES]];
    }];
  }
  if (promises.count || [self attach:board]) return YES;
  NSString *string = [board stringForType:NSPasteboardTypeString];
  if (string) [self.prompt insertText:string replacementRange:self.prompt.selectedRange];
  return string != nil;
}

- (void)add:(Preview *)file {
  __weak App *weak = self;
  __weak Preview *added = file;
  file.onRemove = ^{
    [weak remove:added];
  };
  self.files = [self.files arrayByAddingObject:file];
  [self.back addSubview:file];
  [self showError:nil];
}

- (void)remove:(Preview *)file {
  if (file.temporary) [NSFileManager.defaultManager removeItemAtPath:file.path error:nil];
  [file removeFromSuperview];
  self.files = [self.files filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(Preview *other, NSDictionary *bindings) {
    (void)bindings;
    return other != file;
  }]];
  [self showError:nil];
}

#pragma mark start

- (void)start:(BOOL)show {
  NSString *path = self.path;
  NSArray<Preview *> *files = self.files;
  NSString *typed = [self.prompt.string stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
  NSMutableArray<NSDictionary *> *sent = [NSMutableArray new];
  for (Preview *file in files) [sent addObject:@{@"path" : file.path, @"temporary" : @(file.temporary)}];
  if (!self.repos[self.machine] || self.locating) return [self showError:@"repository の一覧を読み込んでいます。少し待ってからもう一度押してください"];
  if (!path) return [self showError:self.repo.length ? [NSString stringWithFormat:@"%@ に %@ がありません。⌘R で選んでください", self.machineLabel, self.repo] : @"⌘R で repository を選んでください"];
  if (!self.agent && (typed.length || files.count)) return [self showError:@"shell には文章やファイルを渡せません。⇧⇥ で Claude Code に切り替えてください"];
  NSDictionary *request = @{
    @"path" : path,
    @"machine" : self.machine.length ? self.machine : NSNull.null,
    @"priority" : [NSString stringWithFormat:@"P%ld", (long)self.priority + 1],
    @"agent" : @(self.agent),
    @"prompt" : typed,
    @"files" : sent,
    @"show" : @(show),
  };
  // The panel is free for the next prompt at once; a failure brings this one back.
  for (Preview *file in files) [file removeFromSuperview];
  self.files = @[];
  [self setText:@""];
  [self close];
  [self run:@[ @"start" ] input:[NSJSONSerialization dataWithJSONObject:request options:0 error:nil] done:^(id made, NSString *error) {
    if (made) return;
    NSString *next = self.prompt.string;
    self.files = [files arrayByAddingObjectsFromArray:self.files];
    for (Preview *file in files) [self.back addSubview:file];
    [self setText:next.length ? [NSString stringWithFormat:@"%@\n\n%@", typed, next] : typed];
    if (!self.panel.visible) [self open];
    [self showError:error];
  }];
}

#pragma mark panel

- (void)showError:(NSString *)error {
  self.errorLine.stringValue = error ?: @"";
  [self show];
}

- (void)setText:(NSString *)string {
  self.prompt.string = string;
  [self show];
}

- (void)put:(Word *)word text:(NSString *)string frame:(NSRect)frame {
  word.text = string;
  word.toolTip = string;
  word.frame = frame;
  word.needsDisplay = YES;
}

// Fills in the choices and lays everything out. Only the prompt and the lists change the height, and
// the panel grows downwards: its top edge stays where it opened.
- (void)show {
  [self suggest];
  CGFloat y = [self lay];
  NSRect frame = self.panel.frame;
  frame.origin.y = NSMaxY(frame) - y;
  frame.size = NSMakeSize(kWidth, y);
  [self.panel setFrame:[self fit:frame near:NSMakePoint(NSMidX(frame), NSMaxY(frame) - 1)] display:YES];
  self.back.needsDisplay = YES;
}

// Lays out the prompt and gives the height it takes.
- (CGFloat)layPromptAt:(NSPoint)at width:(CGFloat)inner least:(CGFloat)least {
  // The text view pads its lines, so it starts that much further left to line up with the choices.
  CGFloat padding = self.prompt.textContainer.lineFragmentPadding;
  // Set here rather than by autoresizing, which makes it twice as wide when built with an older SDK.
  [self.prompt setFrameSize:NSMakeSize(inner + 2 * padding, NSHeight(self.prompt.frame))];
  [self.prompt.layoutManager ensureLayoutForTextContainer:self.prompt.textContainer];
  CGFloat used = ceil(NSHeight([self.prompt.layoutManager usedRectForTextContainer:self.prompt.textContainer]));
  // Three lines from the start, so what is below stays in place while a short prompt grows.
  CGFloat height = MIN(MAX(used, least), kMaxText);
  // The empty lines take clicks too.
  self.prompt.minSize = NSMakeSize(0, height);
  [self.prompt setFrameSize:NSMakeSize(NSWidth(self.prompt.frame), MAX(used, height))];
  self.scroll.frame = NSMakeRect(at.x - padding, at.y, inner + 2 * padding, height);
  return height;
}

// NOTE: the priority colors Herdr's sidebar draws.
- (NSColor *)colorOfPriority:(NSInteger)priority {
  return @[ rgb(0xe06c75), rgb(0xe5c07b), rgb(0x98c379) ][priority];
}

// Lays out the files and gives the height of their rows, 0 without files.
- (CGFloat)layFilesAt:(NSPoint)at width:(CGFloat)inner {
  CGFloat left = at.x, y = at.y;
  for (Preview *file in self.files) {
    if (left > at.x && left + file.width > at.x + inner) {
      left = at.x;
      y += kShelf + 8;
    }
    file.frame = NSMakeRect(left, y, file.width, kShelf);
    file.needsDisplay = YES;
    left += file.width + 8;
  }
  return self.files.count ? y + kShelf - at.y : 0;
}

- (BOOL)missing {
  return self.repos[self.machine] && !self.locating && !self.path;
}

// Pairs of a key and what it does now.
- (NSArray<NSArray<NSString *> *> *)hints {
  if (self.searching) return @[ @[ @"⏎", @"選択する" ], @[ @"↑↓", @"移動する" ], @[ @"esc", @"選択をやめる" ] ];
  if (self.suggesting) return @[ @[ @"⏎", @"入力する" ], @[ @"↑↓", @"移動する" ], @[ @"esc", @"候補を閉じる" ] ];
  NSString *stay = @"今の画面のまま起動";
  return self.origin ? @[ @[ @"⏎", @"起動して新しい space に移動" ], @[ self.otherKey, stay ] ] : @[ @[ @"⏎", stay ], @[ self.otherKey, @"起動して Herdr に移動" ] ];
}

- (CGFloat)lay {
  CGFloat room = kWidth - 2 * kPad, y = kPad - 2;
  y += [self layPromptAt:NSMakePoint(kPad, y) width:room least:kMinText] + 12;
  CGFloat shelf = [self layFilesAt:NSMakePoint(kPad, y) width:room];
  if (shelf) y += shelf + 12;

  // The text of the first choice lines up with the prompt.
  CGFloat x = kEdge, repo = 178, machine = 130, agent = 148, start = 140, pill = 32, numbers = 44;
  self.repoWord.color = self.missing ? ERROR : self.searching ? ACCENT : TEXT;
  self.repoWord.fill = self.searching ? [ACCENT colorWithAlphaComponent:0.2] : nil;
  [self put:self.repoWord text:self.repo.length ? self.repo.lastPathComponent : @"repository" frame:NSMakeRect(x, y + 2, repo, kChoice - 4)];
  x += repo;
  [self put:self.machineWord text:self.machineLabel frame:NSMakeRect(x, y + 2, machine, kChoice - 4)];
  x += machine;
  [self put:self.agentWord text:self.agent ? @"Claude Code" : @"shell" frame:NSMakeRect(x, y + 2, agent, kChoice - 4)];
  x = kWidth - kEdge - start;
  self.startWord.key = self.otherHeld ? self.otherKey : @"⏎";
  [self put:self.startWord text:self.agent ? @"Claude を起動" : @"shell を起動" frame:NSMakeRect(x, y, start, kChoice)];
  x -= 8 + numbers;
  self.numbers.frame = NSMakeRect(x, y + (kChoice - 16) / 2, numbers, 16);
  x -= 4 + 3 * pill + 4;
  for (NSInteger i = 0; i < 3; i++) {
    Word *word = self.priorityWords[i];
    BOOL on = i == self.priority;
    word.color = on ? SOLID : MUTED;
    word.fill = on ? [self colorOfPriority:i] : nil;
    [self put:word text:word.text frame:NSMakeRect(x + i * (pill + 2), y + (kChoice - 28) / 2, pill, 28)];
  }
  y += kChoice + kEdge;

  // An error takes the line of the hints, so it moves nothing.
  self.back.strip = NSMakeRect(0, y, kWidth, kStrip);
  self.errorLine.hidden = self.errorLine.stringValue.length == 0;
  self.hint.hidden = !self.errorLine.hidden;
  self.errorLine.frame = self.hint.frame = NSMakeRect(kPad - 2, y + (kStrip - 16) / 2, room + 4, 16);
  self.errorLine.toolTip = self.errorLine.stringValue;
  NSMutableAttributedString *hint = [NSMutableAttributedString new];
  for (NSArray<NSString *> *pair in self.hints) {
    [hint appendAttributedString:[[NSAttributedString alloc] initWithString:[pair[0] stringByAppendingString:@"  "] attributes:style([NSFont systemFontOfSize:12 weight:NSFontWeightSemibold], TEXT)]];
    [hint appendAttributedString:[[NSAttributedString alloc] initWithString:[pair[1] stringByAppendingString:@"      "] attributes:style([NSFont systemFontOfSize:12], MUTED)]];
  }
  self.hint.attributedStringValue = hint;
  y += kStrip;

  self.search.hidden = self.lens.hidden = self.list.hidden = !self.searching;
  if (self.searching) {
    self.lens.frame = NSMakeRect(kPad, y + 17, 16, 16);
    self.search.frame = NSMakeRect(kPad + 24, y + 15, room - 24, 20);
    y += kFind + 4;
    self.list.frame = NSMakeRect(kList, y, kWidth - 2 * kList, kRow * kRows);
    self.list.needsDisplay = YES;
    y += kRow * kRows + kList;
  }
  CGFloat skills = [self laySkillsAt:NSMakePoint(kList, y + kList) width:kWidth - 2 * kList];
  return skills ? y + skills + 2 * kList : y;
}

- (NSRect)fit:(NSRect)frame near:(NSPoint)point {
  NSRect area = (self.panel.screen ?: NSScreen.mainScreen).visibleFrame;
  for (NSScreen *screen in NSScreen.screens) {
    if (NSMouseInRect(point, screen.frame, NO)) area = screen.visibleFrame;
  }
  frame.origin.x = MAX(NSMinX(area), MIN(NSMinX(frame), NSMaxX(area) - NSWidth(frame)));
  frame.origin.y = MAX(NSMinY(area), MIN(NSMinY(frame), NSMaxY(area) - NSHeight(frame)));
  return frame;
}

- (void)nextPlaceholder:(NSDate *)now {
  NSDateComponents *time = [[NSCalendar calendarWithIdentifier:NSCalendarIdentifierGregorian] components:NSCalendarUnitHour | NSCalendarUnitWeekday fromDate:now];
  NSMutableArray<NSString *> *always = [NSMutableArray new], *timely = [NSMutableArray new];
  for (NSDictionary *p in self.placeholders) {
    NSArray<NSNumber *> *hours = p[@"hours"], *days = p[@"days"];
    // Never the same one twice in a row.
    if ([p[@"text"] isEqual:self.prompt.placeholder]) continue;
    if (days && ![days containsObject:@(time.weekday - 1)]) continue;
    if (hours) {
      NSInteger from = hours[0].integerValue, to = hours[1].integerValue;
      BOOL after = time.hour >= from, before = time.hour < to;
      if (from < to ? !(after && before) : !(after || before)) continue;
    }
    [hours || days ? timely : always addObject:p[@"text"]];
  }
  NSArray<NSString *> *pool = timely.count && arc4random_uniform(2) ? timely : always;
  if (!pool.count) return;
  self.prompt.placeholder = pool[arc4random_uniform((uint32_t)pool.count)];
  self.prompt.needsDisplay = YES;
}

- (void)open {
  [self nextPlaceholder:NSDate.date];
  if (self.searching) self.repo = self.before;
  // A prompt that was not sent stays with its choices, and so does a panel that is still open.
  if (self.prompt.string.length == 0 && !self.files.count && !self.panel.visible) {
    [self selectDefaults];
    self.locating = nil;
    if (self.origin) [self locate:self.origin];
  }
  self.searching = self.otherHeld = self.dismissed = NO;
  [self.asked removeAllObjects];
  [self showError:nil];
  CGFloat height = NSHeight(self.panel.frame);
  if (self.origin) {
    NSRect herdr = self.herdrFrame;
    NSRect middle = NSMakeRect(round(NSMidX(herdr) - kWidth / 2), round(NSMidY(herdr) - height / 2), kWidth, height);
    [self.panel setFrame:[self fit:middle near:NSMakePoint(NSMidX(middle), NSMidY(middle))] display:YES];
    [self focus];
    return [self refresh];
  }
  // Just below the pointer, with the start of the text near it. There is room for the search from the
  // start, so opening it near the bottom of the screen doesn't push the panel up.
  NSPoint mouse = NSEvent.mouseLocation;
  NSRect room = [self fit:NSMakeRect(mouse.x - 40, mouse.y - 16 - kRoom, kWidth, kRoom) near:mouse];
  [self.panel setFrame:NSMakeRect(NSMinX(room), NSMaxY(room) - height, kWidth, height) display:YES];
  [self focus];
  [self refresh];
}

// The frame of Herdr's front window. The frames of other apps' windows need no privacy permission.
- (NSRect)herdrFrame {
  NSArray<NSNumber *> *pids = [[NSRunningApplication runningApplicationsWithBundleIdentifier:@"dev.herdr.app"] valueForKey:@"processIdentifier"];
  NSArray<NSDictionary *> *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  for (NSDictionary *window in windows) {
    CGRect frame;
    if (![pids containsObject:window[(id)kCGWindowOwnerPID]] || [window[(id)kCGWindowLayer] integerValue] != 0) continue;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[(id)kCGWindowBounds], &frame)) continue;
    // It counts down from the top of the first screen, and AppKit up from its bottom.
    frame.origin.y = NSMaxY(NSScreen.screens[0].frame) - CGRectGetMaxY(frame);
    return frame;
  }
  return NSScreen.mainScreen.visibleFrame;
}

// The panel becomes the front app, not only the key window: a launcher that pastes, such as Raycast,
// sends it to the front app.
- (void)focus {
  [NSApp activateIgnoringOtherApps:YES];
  [self.panel makeKeyAndOrderFront:nil];
  [self castShadow];
  [self.panel makeFirstResponder:self.prompt];
}

- (NSRect)shadeFrame {
  return NSInsetRect(self.panel.frame, -kShade, -kShade);
}

// As a child the shadow moves with the panel, but it does not take its size.
- (void)castShadow {
  [self.shade setFrame:self.shadeFrame display:YES];
  if (!self.shade.parentWindow) [self.panel addChildWindow:self.shade ordered:NSWindowBelow];
}

- (void)windowDidResize:(NSNotification *)notification {
  (void)notification;
  if (self.shade.parentWindow) [self castShadow];
}

- (void)hide {
  [self.panel removeChildWindow:self.shade];
  [self.shade orderOut:nil];
  [self.panel orderOut:nil];
}

// Hiding gives the front back to the app that had it. If another app has taken it since, it stays there.
- (void)close {
  BOOL active = NSApp.active;
  [self hide];
  if (active) [NSApp hide:nil];
}

// A panel left open behind another app's keyboard comes to the pointer instead of closing.
- (void)toggle {
  if (self.panel.visible && self.panel.keyWindow) return [self close];
  self.origin = nil;
  [self open];
}

- (void)openFrom:(NSDictionary *)origin {
  self.origin = origin;
  [self open];
}

// From Herdr the new session is shown, and Control leaves it in the background; from any other app it
// stays in the background, and Command shows it.
- (BOOL)shows {
  return self.otherHeld != (self.origin != nil);
}

- (NSEventModifierFlags)otherModifier {
  return self.origin ? NSEventModifierFlagControl : NSEventModifierFlagCommand;
}

- (NSString *)otherKey {
  return self.origin ? @"⌃⏎" : @"⌘⏎";
}

// Without the keyboard Esc no longer reaches the panel, so opened from Herdr it closes with it. What
// was typed is there the next time. The app that took the front keeps it, so nothing is hidden here.
- (void)leave {
  if (self.origin) [self hide];
}

- (void)appActivated:(NSNotification *)notification {
  NSRunningApplication *front = notification.userInfo[NSWorkspaceApplicationKey];
  if (front.processIdentifier != getpid()) [self leave];
}

// Opened from any other app the panel stays, so that files can be fetched from there. The release of a
// key that is held now goes to that app.
- (void)windowDidResignKey:(NSNotification *)notification {
  (void)notification;
  self.otherHeld = NO;
  [self show];
}

- (void)textDidChange:(NSNotification *)notification {
  (void)notification;
  [self showError:nil];
}

// The skills belong to the word at the insertion point.
- (void)textViewDidChangeSelection:(NSNotification *)notification {
  (void)notification;
  if (self.suggesting) [self show];
}

// Keys an input method uses while composing never get here.
- (BOOL)textView:(NSTextView *)view doCommandBySelector:(SEL)selector {
  (void)view;
  if (self.suggesting && [self suggestKey:selector]) return YES;
  if (selector == @selector(insertNewline:)) {
    [self start:self.origin != nil];
  } else if (selector == @selector(insertTab:)) {
    [self nextMachine];
  } else if (selector == @selector(insertBacktab:)) {
    [self toggleAgent];
  } else if ((selector == @selector(moveUp:) && [self atEdge:YES]) || (selector == @selector(moveDown:) && [self atEdge:NO])) {
    [self openSearch:selector == @selector(moveUp:) ? -1 : 1];
  } else if (selector == @selector(deleteBackward:) && self.prompt.string.length == 0 && self.files.count) {
    [self remove:self.files.lastObject];
  } else if (selector == @selector(cancelOperation:)) {
    [self close];
  } else {
    return NO;
  }
  return YES;
}

// There is no menu bar to carry the usual editing shortcuts.
- (BOOL)key:(NSEvent *)event {
  if (![self.panel.firstResponder isKindOfClass:NSTextView.class]) return NO;
  // The search field types through a text view too, the panel's field editor.
  NSTextView *typing = (NSTextView *)self.panel.firstResponder;
  NSEventModifierFlags flags = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask & ~(NSEventModifierFlagCapsLock | NSEventModifierFlagNumericPad | NSEventModifierFlagFunction);
  NSString *key = event.charactersIgnoringModifiers.lowercaseString;
  // Ctrl+V is what Claude Code pastes images with.
  BOOL paste = [key isEqual:@"v"] && (flags == NSEventModifierFlagCommand || flags == NSEventModifierFlagControl);
  if (paste && typing == self.prompt && [self paste:NSPasteboard.generalPasteboard]) return YES;
  if (flags == self.otherModifier && [key isEqual:@"\r"] && !typing.hasMarkedText && !self.searching) [self start:self.origin == nil];
  else if (flags == (NSEventModifierFlagCommand | NSEventModifierFlagShift) && [key isEqual:@"z"]) [typing.undoManager redo];
  else if (flags != NSEventModifierFlagCommand) return NO;
  else if ([key isEqual:@"r"]) self.searching ? [self closeSearch:YES] : [self openSearch:0];
  else if ([@[ @"1", @"2", @"3" ] containsObject:key]) [self choosePriority:key.integerValue - 1];
  else if ([key isEqual:@"a"]) [typing selectAll:nil];
  else if ([key isEqual:@"c"]) [typing copy:nil];
  else if ([key isEqual:@"x"]) [typing cut:nil];
  else if ([key isEqual:@"v"]) [typing pasteAsPlainText:nil];
  else if ([key isEqual:@"z"]) [typing.undoManager undo];
  else if ([key isEqual:@"w"] || (self.origin && [key isEqual:@"n"])) [self close];
  else return NO;
  return YES;
}

- (Word *)word:(NSString *)string key:(NSString *)key action:(void (^)(void))action {
  Word *word = [Word new];
  word.text = string;
  word.key = key;
  word.color = TEXT;
  word.keyColor = MUTED;
  word.action = action;
  [self.back addSubview:word];
  return word;
}

- (void)build {
  self.repos = [NSMutableDictionary new];
  self.skills = self.savedSkills;
  self.asked = [NSMutableSet new];
  self.loading = [NSMutableSet new];
  self.failures = [NSMutableDictionary new];
  self.files = @[];
  self.panel = [[Panel alloc] initWithContentRect:NSMakeRect(0, 0, kWidth, 120)
                                        styleMask:NSWindowStyleMaskBorderless
                                          backing:NSBackingStoreBuffered
                                            defer:NO];
  self.panel.level = NSFloatingWindowLevel;
  self.panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
  self.panel.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
  self.panel.hidesOnDeactivate = NO;
  self.panel.opaque = NO;
  self.panel.backgroundColor = NSColor.clearColor;
  self.panel.hasShadow = NO;
  self.panel.delegate = self;
  self.panel.movableByWindowBackground = YES;
  __weak App *weak = self;
  Back *back = [Back new];
  back.onDrop = ^BOOL(NSPasteboard *board) {
    return [weak drop:board];
  };
  [back registerForDraggedTypes:[NSFilePromiseReceiver.readableDraggedTypes arrayByAddingObjectsFromArray:@[ NSPasteboardTypeFileURL, NSPasteboardTypePNG, NSPasteboardTypeTIFF, NSPasteboardTypeString ]]];
  // By name, because the SDK this is built with does not have it. NSVisualEffectView came out as a plain
  // gray, whatever was behind the panel.
  NSView *glass = [[NSClassFromString(@"NSGlassEffectView") alloc] initWithFrame:self.panel.contentView.bounds];
  [glass setValue:@(kRadius) forKey:@"cornerRadius"];
  back.frame = self.panel.contentView.bounds;
  back.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
  back.plain = !glass;
  [glass setValue:back forKey:@"contentView"];
  self.back = back;
  self.panel.contentView = glass ?: back;
  self.shade = [[NSWindow alloc] initWithContentRect:self.shadeFrame styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
  self.shade.level = self.panel.level;
  self.shade.collectionBehavior = self.panel.collectionBehavior;
  self.shade.opaque = NO;
  self.shade.backgroundColor = NSColor.clearColor;
  self.shade.hasShadow = NO;
  self.shade.ignoresMouseEvents = YES;
  self.shade.releasedWhenClosed = NO;
  self.shade.contentView = [Shade new];
  self.panel.onKey = ^BOOL(NSEvent *event) {
    return [weak key:event];
  };
  self.panel.onModifiers = ^(NSEventModifierFlags flags) {
    weak.otherHeld = (flags & weak.otherModifier) != 0;
    [weak show];
  };

  self.prompt = [[PromptView alloc] initWithFrame:NSMakeRect(0, 0, kWidth - 2 * kPad, kMinText)];
  self.prompt.delegate = self;
  self.prompt.onCompose = ^{
    [weak show];
  };
  self.prompt.placeholder = @"今日は何をしましょう";
  self.prompt.font = [NSFont systemFontOfSize:18];
  self.prompt.textColor = TEXT;
  self.prompt.insertionPointColor = ACCENT;
  self.prompt.drawsBackground = NO;
  self.prompt.richText = NO;
  self.prompt.allowsUndo = YES;
  // A prompt can hold code and options, which smart punctuation would change.
  self.prompt.automaticQuoteSubstitutionEnabled = NO;
  self.prompt.automaticDashSubstitutionEnabled = NO;
  self.prompt.automaticTextReplacementEnabled = NO;
  self.prompt.automaticSpellingCorrectionEnabled = NO;
  self.prompt.textContainerInset = NSZeroSize;
  self.prompt.verticallyResizable = YES;
  self.prompt.autoresizingMask = NSViewNotSizable;
  self.prompt.maxSize = NSMakeSize(CGFLOAT_MAX, CGFLOAT_MAX);
  self.scroll = [NSScrollView new];
  self.scroll.drawsBackground = NO;
  self.scroll.hasVerticalScroller = YES;
  self.scroll.scrollerStyle = NSScrollerStyleOverlay;
  self.scroll.autohidesScrollers = YES;
  self.scroll.documentView = self.prompt;
  [self.back addSubview:self.scroll];

  self.repoWord = [self word:@"" key:@"↑↓" action:^{ weak.searching ? [weak closeSearch:YES] : [weak openSearch:0]; }];
  self.machineWord = [self word:@"" key:@"⇥" action:^{ [weak nextMachine]; }];
  self.agentWord = [self word:@"" key:@"⇧⇥" action:^{ [weak toggleAgent]; }];
  self.startWord = [self word:@"" key:@"⏎" action:^{ [weak start:weak.shows]; }];
  self.startWord.fill = ACCENT;
  self.startWord.color = SOLID;
  self.startWord.keyColor = [SOLID colorWithAlphaComponent:0.8];
  self.startWord.round = YES;
  NSMutableArray<Word *> *priorities = [NSMutableArray new];
  for (NSInteger i = 0; i < 3; i++) {
    Word *word = [self word:[NSString stringWithFormat:@"P%ld", (long)i + 1] key:@"" action:^{ [weak choosePriority:i]; }];
    word.round = YES;
    [priorities addObject:word];
  }
  self.priorityWords = priorities;

  self.numbers = [NSTextField labelWithString:@"⌘1–3"];
  self.numbers.font = [NSFont systemFontOfSize:12];
  self.numbers.textColor = MUTED;
  self.hint = [NSTextField labelWithString:@""];
  self.hint.lineBreakMode = NSLineBreakByTruncatingTail;
  self.errorLine = [NSTextField labelWithString:@""];
  self.errorLine.font = [NSFont systemFontOfSize:12];
  self.errorLine.textColor = ERROR;
  self.errorLine.lineBreakMode = NSLineBreakByTruncatingTail;
  self.search = [NSTextField new];
  self.search.bordered = NO;
  self.search.drawsBackground = NO;
  self.search.focusRingType = NSFocusRingTypeNone;
  self.search.delegate = self;
  self.search.font = [NSFont systemFontOfSize:15];
  self.search.textColor = TEXT;
  self.search.placeholderAttributedString = [[NSAttributedString alloc] initWithString:@"repository を絞り込む" attributes:style(self.search.font, MUTED)];
  self.lens = [NSImageView imageViewWithImage:[NSImage imageWithSystemSymbolName:@"magnifyingglass" accessibilityDescription:nil]];
  self.lens.contentTintColor = ACCENT;
  self.list = [List new];
  self.list.empty = @"一致する repository がありません";
  self.list.onMove = ^{
    [weak follow];
  };
  self.list.onPick = ^{
    [weak pickRepo];
  };
  self.skillList = [List new];
  self.skillList.empty = @"skill を読み込んでいます";
  self.skillList.onPick = ^{
    [weak pickSkill];
  };
  for (NSView *view in @[ self.numbers, self.hint, self.errorLine, self.lens, self.search, self.list, self.skillList ]) [self.back addSubview:view];

  [self selectDefaults];
  [self show];
}

static OSStatus pressed(EventHandlerCallRef next, EventRef event, void *app) {
  (void)next;
  (void)event;
  [(__bridge App *)app toggle];
  return noErr;
}

static CFDataRef asked(CFMessagePortRef port, SInt32 message, CFDataRef data, void *app) {
  (void)port;
  (void)message;
  id origin = data ? [NSJSONSerialization JSONObjectWithData:(__bridge NSData *)data options:0 error:nil] : nil;
  if ([origin isKindOfClass:NSDictionary.class]) [(__bridge App *)app openFrom:origin];
  return NULL;
}

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
  (void)notification;
  [self build];
  [self refresh];
  EventTypeSpec type = {kEventClassKeyboard, kEventHotKeyPressed};
  EventHotKeyID id = {'hrdr', 1};
  EventHotKeyRef key;
  OSStatus status = InstallApplicationEventHandler(NewEventHandlerUPP(pressed), 1, &type, (__bridge void *)self, NULL);
  if (status == noErr) status = RegisterEventHotKey(kVK_Space, optionKey, id, GetApplicationEventTarget(), 0, &key);
  if (status != noErr) {
    fprintf(stderr, "cannot register the hotkey: %d\n", (int)status);
    exit(1);
  }
  [NSWorkspace.sharedWorkspace.notificationCenter addObserver:self selector:@selector(appActivated:) name:NSWorkspaceDidActivateApplicationNotification object:nil];
  // For a panel that did not get the front, where a click activates nothing. While it has the front, a
  // click outside can be on the candidates of an input method.
  [NSEvent addGlobalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown | NSEventMaskRightMouseDown handler:^(NSEvent *event) {
    (void)event;
    if (!NSApp.active) [self leave];
  }];
  CFMessagePortContext context = {0, (__bridge void *)self, NULL, NULL, NULL};
  CFMessagePortRef port = CFMessagePortCreateLocal(NULL, PORT, asked, &context, NULL);
  if (!port) {
    fprintf(stderr, "cannot listen for --open\n");
    exit(1);
  }
  CFRunLoopAddSource(CFRunLoopGetMain(), CFMessagePortCreateRunLoopSource(NULL, port, 0), kCFRunLoopCommonModes);
}

@end

static int askToOpen(NSString *machine, NSString *folder) {
  NSData *origin = [NSJSONSerialization dataWithJSONObject:@{@"machine" : machine, @"folder" : folder} options:0 error:nil];
  CFMessagePortRef port = CFMessagePortCreateRemote(NULL, PORT);
  if (port && CFMessagePortSendRequest(port, 0, (__bridge CFDataRef)origin, 1, 0, NULL, NULL) == kCFMessagePortSuccess) return 0;
  fprintf(stderr, "quick session のパネルが起動していない\n");
  return 1;
}

int main(int argc, char **argv) {
  @autoreleasepool {
    NSArray<NSString *> *arguments = NSProcessInfo.processInfo.arguments;
    BOOL opens = argc > 1 && [arguments[1] isEqual:@"--open"];
    if (argc < 2 || (opens && argc != 4)) {
      fprintf(stderr, "usage: %s <command> [args...]\n       %s --open <machine> <folder>\n", argv[0], argv[0]);
      return 2;
    }
    if (opens) return askToOpen(arguments[2], arguments[3]);
    App *app = [App new];
    app.command = [arguments subarrayWithRange:NSMakeRange(1, arguments.count - 1)];
    NSApplication *application = NSApplication.sharedApplication;
    application.activationPolicy = NSApplicationActivationPolicyAccessory;
    application.delegate = app;
    [application run];
  }
  return 0;
}
